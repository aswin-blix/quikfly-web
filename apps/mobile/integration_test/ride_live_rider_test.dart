// S2 (docs/interconnect-test-plan.md): a live ride through the customer app's real screens, with the captain played
// through /driver (the calls QuikFly Captain makes). Needs the local API and world.mjs first; run with
// tool/e2e.sh ride_live_rider.
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:quikfly/main.dart' as app;
import 'package:quikfly/router.dart';

import 'support/world.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('S2 QuikFly: book → searching → captain coming → here (PIN) → on trip → done, receipt; staff and partner see it', (tester) async {
    // Start signed out (the Keychain keeps a login across reinstalls).
    await const FlutterSecureStorage().delete(key: 'quikfly.token');
    final staff = await ApiActor.staff();
    final partner = await ApiActor.person(People.partnerPhone);
    final rider = await ApiActor.person(People.riderPhone);

    // The captain waits online at Chennai Central, the pickup.
    final places = ((await ApiActor.request('GET', '/config')) as Map<String, dynamic>)['places'] as List;
    final central = places.firstWhere((p) => p['name'] == 'Chennai Central') as Map<String, dynamic>;
    final captain = await CaptainActor.signIn();
    await captain.goOnline(x: central['x'] as num, y: central['y'] as num);
    String? rideId;
    var finished = false;
    addTearDown(() async {
      // A failed run mustn't leave the ride (and the captain) busy for the next one.
      if (!finished && rideId != null) await rider.call('POST', '/rides/$rideId/cancel').catchError((_) => null);
      await captain.goOffline();
    });

    // Home → Car Ride; pickup Chennai Central, drop T. Nagar.
    app.main();
    await tapOn(tester, find.text('Car Ride'));
    await pumpUntil(tester, find.text('Book a cab'), what: 'the ride screen');
    // The pickup starts on a default place; change it to Chennai Central.
    await tapOn(tester, find.text('T. Nagar').first);
    await pumpUntil(tester, find.text('Pickup location'), what: 'the pickup search');
    await tapOn(tester, find.widgetWithText(ListTile, 'Chennai Central'));
    await tapOn(tester, find.text('Where to?'));
    await tapOn(tester, find.widgetWithText(ListTile, 'T. Nagar'));
    await pumpUntil(tester, find.textContaining('CHOOSE A RIDE'), what: 'the fares');
    await tapOn(tester, find.text('Mini'));
    // Book (as a signed-out visitor, the login comes first, then the booking carries on).
    await tapOn(tester, find.textContaining('Book Mini'));
    await signInOnScreen(tester, People.riderPhone, name: 'E2E Rider');

    // Searching: nothing is paid until a captain accepts.
    await pumpUntil(tester, find.text('Asking the nearest captain. You pay only once one accepts.'), what: 'searching');
    final offered = await captain.waitFor(tester, (s) => s['offer'] != null, what: 'the offer');
    final offer = offered['offer'] as Map<String, dynamic>;
    rideId = offer['rideId'] as String;
    expect(offer['pickup']['name'], 'Chennai Central');
    expect(offer['drop']['name'], 'T. Nagar');
    expect(((await rider.call('GET', '/bookings')) as List).where((b) => b['rideId'] == rideId), isEmpty, reason: 'nothing paid while searching');

    // The captain accepts: the rider sees them coming, and the app pays.
    await captain.post('/offers/$rideId/accept');
    await pumpUntil(tester, find.text('CAPTAIN ON THE WAY'), what: 'captain coming');
    expect(find.text('E2E Captain'), findsOneWidget, reason: "the captain's name on the rider's card");
    await captain.waitFor(tester, (s) => s['ride']?['booked'] == true, what: "the rider's payment");
    final booking = ((await rider.call('GET', '/bookings')) as List).firstWhere((b) => b['rideId'] == rideId) as Map<String, dynamic>;

    // Arrived: the rider's screen says so and shows the PIN; the captain starts with it.
    await captain.post('/rides/$rideId/arrived');
    await pumpUntil(tester, find.text('YOUR CAPTAIN IS HERE'), what: 'captain here');
    final pin = ((await rider.call('GET', '/rides/$rideId')) as Map<String, dynamic>)['otp'] as String;
    expect(find.text(pin), findsOneWidget, reason: 'the PIN on screen');
    await captain.post('/rides/$rideId/start', {'otp': pin});
    await pumpUntil(tester, find.text('ON TRIP'), what: 'on trip');
    expect(find.textContaining('min to drop'), findsOneWidget);

    // The captain ends the trip: the rider's done card, and a rating.
    await captain.post('/rides/$rideId/complete');
    finished = true;
    await pumpUntil(tester, find.text('YOU HAVE ARRIVED'), what: 'the done card');
    expect(find.text('Rate your ride with E2E Captain'), findsOneWidget);
    await tapOn(tester, find.byTooltip('5 stars'));
    await pumpUntil(tester, find.text('Thanks for your feedback!'));

    // The receipt: the booking's tax invoice.
    router.push('/invoice/${booking['id']}');
    await pumpUntil(tester, find.text('Tax invoice'), what: 'the invoice');
    await pumpUntil(tester, find.text('Invoice no. INV-${booking['id']}'), what: "the invoice's number");

    // Everyone else sees the result.
    expect((await rider.call('GET', '/bookings/${booking['id']}'))['status'], 'completed', reason: 'rider booking');
    final trips = await partner.call('GET', '/vendor/trips') as List;
    expect(trips.any((t) => t['bookingId'] == booking['id']), isTrue, reason: 'partner trips');
    final seenByStaff = await staff.call('GET', '/admin/bookings/${booking['id']}') as Map<String, dynamic>;
    expect('${seenByStaff['status'] ?? seenByStaff['booking']?['status']}', 'completed', reason: 'admin booking');
  }, timeout: const Timeout(Duration(minutes: 6)));
}
