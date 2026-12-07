// S6a (docs/interconnect-test-plan.md): a bus parcel booked in the customer app's real screens, moved by counter staff
// at each end (real `counter` logins, played through /admin, the calls the admin panel makes). The app's parcel screen
// follows each move, shows the collection code when it's ready, and the sender's inbox is told. Needs the local API and
// world.mjs first; run with tool/e2e.sh parcel_bus.
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:quikfly/main.dart' as app;
import 'package:quikfly/widgets/ui.dart' show Pill;

import 'support/world.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('S6a QuikFly: bus parcel booked → counters move it → the app follows, shows the code → collected', (tester) async {
    await const FlutterSecureStorage().delete(key: 'quikfly.token');
    final owner = await ApiActor.staff();
    final sender = await ApiActor.person(People.riderPhone);
    final contents = 'E2E books ${DateTime.now().millisecondsSinceEpoch % 100000}';

    // Home → Send a Parcel: a bus parcel on the first departure the screen offers (Chennai → Coimbatore).
    app.main();
    await tapOn(tester, find.text('Send a Parcel'));
    await pumpUntil(tester, find.text('Send a parcel'), what: 'the parcel screen');
    await pumpUntil(tester, find.textContaining('Hand in by'), what: 'the departures');
    await enterLabelled(tester, "What it's worth (₹)", '1500');
    await enterLabelled(tester, "What's inside", contents);
    await enterLabelled(tester, "Receiver's name", 'E2E Collector');
    await enterLabelled(tester, "Receiver's mobile", '9111100008');
    await tapOn(tester, find.byType(CheckboxListTile));
    await pumpUntil(tester, find.textContaining('Total'), what: 'the price');
    await tapOn(tester, find.text('Continue'));

    // Checkout (UPI, demo). The app asks a signed-out visitor to sign in on the way; then they pay.
    final otp = find.text('Send OTP'), toPayment = find.text('Continue to payment'), pay = find.textContaining('Pay ₹');
    for (var step = 0; step < 5; step++) {
      final at = await firstOf(tester, [otp, toPayment, pay, find.text('Booking confirmed!')]);
      if (at == 0) {
        await signInOnScreen(tester, People.riderPhone, name: 'E2E Rider');
      } else if (at == 1) {
        await tapOn(tester, toPayment);
      } else if (at == 2) {
        await tapOn(tester, pay);
      } else {
        break;
      }
    }
    await pumpUntil(tester, find.text('Booking confirmed!'), what: 'confirmed');
    await tapOn(tester, find.text('Track parcel'));
    await pumpUntil(tester, status('Booked'), what: 'the parcel screen (Booked)');

    // Staff find it; a counter login at each end of its route.
    final mine = ((await sender.call('GET', '/bookings')) as List).cast<Map<String, dynamic>>()
        .where((b) => b['service'] == 'parcel').toList()..sort((a, b) => '${b['createdAt']}'.compareTo('${a['createdAt']}'));
    final bookingId = mine.first['id'] as String;
    final parcel = await sender.call('GET', '/bookings/$bookingId/parcel') as Map<String, dynamic>;
    expect(parcel['contents'], contents);
    final legs = (parcel['legs'] as List).cast<Map<String, dynamic>>();
    final operatorId = legs.firstWhere((l) => l['kind'] == 'bus')['operatorId'] as String;
    final origin = await counterStaff(owner, operatorId: operatorId, city: parcel['from'] as String);
    final destination = await counterStaff(owner, operatorId: operatorId, city: parcel['to'] as String);
    Future<void> move(ApiActor counter, int seq, String to, {String? otp}) =>
        counter.call('POST', '/admin/parcels/$bookingId/legs/$seq', {'to': to, 'otp': ?otp});

    // Each step: the counter moves it, and the app's screen follows on its own.
    await move(origin, 0, 'active');
    await refreshUntil(tester, status('At the counter'), what: 'At the counter');
    // A counter moves only its own end.
    await expectLater(move(destination, 1, 'active'), throwsA(isA<Exception>()), reason: "the destination counter can't load the bus");
    await move(origin, 1, 'active');
    await refreshUntil(tester, status('On the bus'), what: 'On the bus');
    await move(destination, 1, 'done');
    await refreshUntil(tester, status('Reached the destination'), what: 'Reached the destination');
    await move(destination, 2, 'active');
    await refreshUntil(tester, status('Ready for collection'), what: 'Ready for collection');

    // Ready: the code shows on the sender's screen, and the inbox says so.
    final code = (await sender.call('GET', '/bookings/$bookingId/parcel') as Map<String, dynamic>)['collectOtp'] as String;
    await pumpUntil(tester, find.text(code), what: 'the collection code on screen');
    expect(find.text('Collection code'), findsOneWidget);
    final inbox = (await sender.call('GET', '/me/notifications') as Map<String, dynamic>)['items'] as List;
    expect(inbox.any((n) => '${n['kind']}' == 'parcel.ready'), isTrue, reason: "the sender's inbox has the ready message");
    expect(inbox.toString(), isNot(contains(code)), reason: 'notifications never carry the code');

    // The receiver brings the code: collected, and the booking completed.
    await expectLater(move(destination, 2, 'done', otp: code == '000000' ? '111111' : '000000'), throwsA(isA<Exception>()), reason: 'a wrong code');
    await move(destination, 2, 'done', otp: code);
    await refreshUntil(tester, status('Collected'), what: 'Collected');
    expect(find.text(code), findsNothing, reason: 'the code goes once it is collected');
    expect((await sender.call('GET', '/bookings/$bookingId') as Map<String, dynamic>)['status'], 'completed');
  }, timeout: const Timeout(Duration(minutes: 6)));
}

/// The parcel's status pill showing [label] (the timeline below repeats the labels).
Finder status(String label) => find.descendant(of: find.byType(Pill), matching: find.text(label));

/// Pulls the parcel screen down until [finder] shows (it re-reads by itself only every ParcelRules.poll, 30 s).
Future<void> refreshUntil(WidgetTester tester, Finder finder, {required String what}) async {
  for (var i = 0; i < 6 && finder.evaluate().isEmpty; i++) {
    await pullToRefresh(tester);
    await firstOf(tester, [finder], timeout: const Duration(seconds: 2));
  }
  await pumpUntil(tester, finder, what: what, timeout: const Duration(seconds: 3));
}

/// Types into the field labelled [label], scrolling to it first.
Future<void> enterLabelled(WidgetTester tester, String label, String text) async {
  final field = find.widgetWithText(TextField, label);
  if (field.evaluate().isEmpty) await scrollTo(tester, field);
  await tester.ensureVisible(field.first);
  await tester.pump(const Duration(milliseconds: 200));
  await tester.enterText(field.first, text);
  await tester.pump(const Duration(milliseconds: 300));
}
