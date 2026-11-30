// S7a (docs/interconnect-test-plan.md): SOS and support from the customer app's real screens. During a live ride (the
// captain played through /driver) the rider presses SOS; staff (through /admin, the calls the admin panel makes) see it
// with the ride's real captain and handle it. After the ride the rider opens a support ticket about it; staff reply,
// and the reply shows in the app's thread and its inbox (a `support.reply`, so never in QuikFly Partner or Captain).
// Needs the local API and world.mjs first; run with tool/e2e.sh support_sos.
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:quikfly/main.dart' as app;

import 'support/world.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('S7a QuikFly: SOS on a live ride reaches staff with the captain; a ticket about it gets a reply in the app', (tester) async {
    await const FlutterSecureStorage().delete(key: 'quikfly.token');
    final staff = await ApiActor.staff();
    final rider = await ApiActor.person(People.riderPhone);
    final captain = await CaptainActor.signIn();
    await captain.goOnline(x: 62, y: 30); // Chennai Central on the demo map
    String? rideId, sosId, ticketId;
    var finished = false;
    addTearDown(() async {
      if (!finished && rideId != null) await rider.call('POST', '/rides/$rideId/cancel').catchError((_) => null);
      await captain.goOffline();
      // Leave no open alert or ticket behind (the smoke test counts open SOS alerts).
      if (sosId != null) await staff.call('POST', '/admin/sos/$sosId/close', {'reason': 'E2E test run'}).catchError((_) => null);
      if (ticketId != null) await staff.call('POST', '/admin/support/$ticketId/close', {}).catchError((_) => null);
    });

    // A live cab, Chennai Central → T. Nagar, booked on screen; the captain accepts.
    app.main();
    await tapOn(tester, find.text('Car Ride'));
    await tapOn(tester, find.text('T. Nagar').first);
    await tapOn(tester, find.widgetWithText(ListTile, 'Chennai Central'));
    await tapOn(tester, find.text('Where to?'));
    await tapOn(tester, find.widgetWithText(ListTile, 'T. Nagar'));
    await tapOn(tester, find.text('Mini'));
    await tapOn(tester, find.textContaining('Book Mini'));
    await signInOnScreen(tester, People.riderPhone, name: 'E2E Rider');
    final offered = await captain.waitFor(tester, (s) => s['offer'] != null, what: 'the offer');
    rideId = offered['offer']['rideId'] as String;
    await captain.post('/offers/$rideId/accept');
    await pumpUntil(tester, find.text('CAPTAIN ON THE WAY'), what: 'captain coming');

    // SOS from the ride's safety sheet.
    await tapOn(tester, find.text('SOS'));
    await tapOn(tester, find.textContaining('Alert QuikFly'));
    await pumpUntil(tester, find.textContaining("QuikFly's safety desk has your SOS"), what: 'the SOS receipt');

    // Staff see it with the ride's real captain, and take it on.
    final open = ((await staff.call('GET', '/admin/sos?status=open')) as List).cast<Map<String, dynamic>>();
    final sos = open.firstWhere((a) => '${a['ride']?['id'] ?? a['rideId']}' == rideId || a.toString().contains(rideId!),
        orElse: () => throw TestFailure('admin SOS does not list the alert for $rideId: $open'));
    sosId = sos['id'] as String;
    expect(sos.toString(), contains('E2E Captain'), reason: "staff see the ride's captain");
    expect(find.textContaining('ref $sosId'), findsOneWidget, reason: 'the rider sees the same reference');
    await staff.call('POST', '/admin/sos/$sosId/acknowledge', {'note': 'Calling the rider'});

    // The ride goes on and ends.
    final pin = (await rider.call('GET', '/rides/$rideId') as Map<String, dynamic>)['otp'] as String;
    await captain.waitFor(tester, (s) => s['ride']?['booked'] == true, what: "the rider's payment");
    await captain.post('/rides/$rideId/arrived');
    await captain.post('/rides/$rideId/start', {'otp': pin});
    await captain.post('/rides/$rideId/complete');
    finished = true;
    await pumpUntil(tester, find.text('YOU HAVE ARRIVED'), what: 'the done card');
    final booking = ((await rider.call('GET', '/bookings')) as List).cast<Map<String, dynamic>>().firstWhere((b) => b['rideId'] == rideId);
    await staff.call('POST', '/admin/sos/$sosId/close', {'reason': 'Rider safe; trip completed'});
    sosId = null;

    // Account → Help centre → My support tickets → New ticket, about this ride.
    await tester.pageBack();
    await tester.pump(const Duration(milliseconds: 600));
    await tapOn(tester, find.text('Account'));
    await tapOn(tester, find.text('Help centre'));
    await tapOn(tester, find.text('My support tickets'));
    await tapOn(tester, find.text('New ticket'));
    // The Booking field (not About: a DropdownButtonFormField<String> also passes an `is <String?>` test).
    await tapOn(tester, find.widgetWithText(DropdownButtonFormField<String?>, 'Booking (optional)'));
    await pumpUntil(tester, find.textContaining(booking['id'] as String), what: 'this booking in the list');
    await tapOn(tester, find.textContaining(booking['id'] as String).last);
    final message = 'E2E: the captain took a long route ${DateTime.now().millisecondsSinceEpoch % 100000}';
    await tester.enterText(find.widgetWithText(TextField, 'What happened?'), message);
    await tapOn(tester, find.text('Send to QuikFly'));
    await pumpUntil(tester, find.text(message), what: 'the new thread');

    // Staff find it, about this booking, and reply.
    final tickets = ((await staff.call('GET', '/admin/support?status=open')) as List).cast<Map<String, dynamic>>();
    final ticket = tickets.firstWhere((t) => t.toString().contains(message), orElse: () => throw TestFailure('admin support does not list the ticket'));
    ticketId = ticket['id'] as String;
    expect(ticket['bookingId'], booking['id'], reason: 'staff see which booking it is about');
    const reply = 'Sorry about that. We have refunded the extra distance to your wallet.';
    await staff.call('POST', '/admin/support/$ticketId/reply', {'body': reply});

    // The app: the reply in the thread (pull to refresh) and in the inbox.
    for (var i = 0; i < 6 && find.text(reply).evaluate().isEmpty; i++) {
      await pullToRefresh(tester);
    }
    await pumpUntil(tester, find.text(reply), what: "staff's reply in the thread");
    expect(find.textContaining('QuikFly support'), findsWidgets, reason: 'marked as from QuikFly');
    final inbox = (await rider.call('GET', '/me/notifications') as Map<String, dynamic>)['items'] as List;
    final note = inbox.cast<Map<String, dynamic>>().firstWhere((n) => n['kind'] == 'support.reply', orElse: () => throw TestFailure('no support.reply'));
    expect('${note['kind']}'.startsWith('vendor.') || '${note['kind']}'.startsWith('driver.'), isFalse,
        reason: 'a customer kind: the Partner and Captain inboxes leave it out (NotificationScope)');

    // The rider closes it once solved; staff see it closed.
    await tapOn(tester, find.text('My problem is solved, close it'));
    await tapOn(tester, find.text('Close it'));
    await pumpUntil(tester, find.text('This request is closed. Need more help? Open a new ticket.'), what: 'closed');
    final closed = await staff.call('GET', '/admin/support/$ticketId') as Map<String, dynamic>;
    expect('${closed['status'] ?? closed['ticket']?['status']}', 'closed');
    ticketId = null;
  }, timeout: const Timeout(Duration(minutes: 6)));
}
