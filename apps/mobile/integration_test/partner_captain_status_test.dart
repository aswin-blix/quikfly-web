// S4b (docs/interconnect-test-plan.md): QuikFly Partner's screens follow the captain. The partner puts their driver on
// the car on screen; the captain (played through /driver) goes online, takes a rider's live ride and ends it, and the
// Drivers tab and Trips tab show each step. Needs the local API and world.mjs first; run with
// tool/e2e.sh partner_captain_status.
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:quikfly/api/vendor_models.dart';
import 'package:quikfly/main_partner.dart' as partner_app;

import 'support/world.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('S4b Partner: assign the driver on screen; Drivers tab shows Online → On a ride → Offline; Trips shows the ride', (tester) async {
    await const FlutterSecureStorage().delete(key: 'quikfly.token');
    final partner = await PartnerActor.signIn();
    final rider = await ApiActor.person(People.riderPhone);
    final car = await partner.car();
    final captain = await CaptainActor.signIn();
    await captain.goOffline();
    await partner.assignCaptain(null);
    String? rideId;
    var finished = false;
    addTearDown(() async {
      if (!finished && rideId != null) await rider.call('POST', '/rides/$rideId/cancel').catchError((_) => null);
      await captain.goOffline();
      await partner.assignCaptain(car['id'] as String).catchError((_) {});
    });

    partner_app.main();
    await tapOn(tester, find.text('Get started'));
    await signInOnScreen(tester, People.partnerPhone, name: 'E2E Partner');

    // Drivers tab: the captain has no vehicle; put them on the car.
    await tapOn(tester, find.text('Drivers'));
    final row = find.text('E2E Captain');
    await pumpUntil(tester, row, what: "the captain's row");
    await tapOn(tester, row);
    await tapOn(tester, find.byWidgetPredicate((w) => w is DropdownButtonFormField));
    await tapOn(tester, find.text('${VendorRules.formatReg(car['regNumber'] as String)} · ${vendorVehicleLabel['car']}').last);
    await pumpUntil(tester, find.text('Assigned'), what: 'the assigned message');
    expect((await partner.captain())['vehicleId'], car['id'], reason: 'the API has the assignment');
    await tester.pageBack();
    await tester.pump(const Duration(milliseconds: 500));

    // The captain goes online at the pickup: the Drivers tab says so after a refresh.
    await captain.goOnline(x: 62, y: 30); // Chennai Central on the demo map
    Future<void> statusShows(String label) async {
      final chip = find.text('Captain: $label');
      final end = DateTime.now().add(const Duration(seconds: 30));
      while (chip.evaluate().isEmpty && DateTime.now().isBefore(end)) {
        await captain.ping();
        await pullToRefresh(tester);
      }
      await pumpUntil(tester, chip, what: 'Captain: $label', timeout: const Duration(seconds: 2));
    }

    await statusShows('Online');

    // A rider books; the captain accepts: On a ride.
    final ride = await bookLiveRide(rider);
    rideId = ride['id'] as String;
    await captain.waitFor(tester, (s) => s['offer']?['rideId'] == rideId, what: 'the offer');
    await captain.post('/offers/$rideId/accept');
    final subtitle = 'E2E S4 ${DateTime.now().millisecondsSinceEpoch}';
    final booking = await rider.call('POST', '/bookings', {
      'service': 'car', 'title': 'E2E live ride', 'subtitle': subtitle, 'payment': 'upi', 'lines': [], 'rideId': rideId,
    }) as Map<String, dynamic>;
    await statusShows('On a ride');

    // The trip: arrived, the PIN, done.
    await captain.post('/rides/$rideId/arrived');
    await captain.post('/rides/$rideId/start', {'otp': ride['otp']});
    await captain.post('/rides/$rideId/complete');
    finished = true;
    await statusShows('Online');

    // Trips tab: the completed ride, driven by the captain on the car.
    await tapOn(tester, find.text('Trips'));
    final trip = find.text(subtitle);
    for (var i = 0; i < 10 && trip.evaluate().isEmpty; i++) {
      await pullToRefresh(tester);
    }
    await pumpUntil(tester, trip, what: 'the trip in the Trips tab');
    final card = find.ancestor(of: trip, matching: find.byType(Row)).first;
    expect(find.descendant(of: card, matching: find.textContaining('Completed')), findsOneWidget, reason: 'the trip is completed');
    expect(find.descendant(of: card, matching: find.textContaining('E2E Captain')), findsOneWidget, reason: 'driven by the captain');
    expect(((await partner.api.call('GET', '/vendor/trips')) as List).any((t) => t['bookingId'] == booking['id']), isTrue);

    // Offline: the Drivers tab follows.
    await captain.goOffline();
    await tapOn(tester, find.text('Drivers'));
    final end = DateTime.now().add(const Duration(seconds: 20));
    while (find.text('Captain: Online').evaluate().isNotEmpty && DateTime.now().isBefore(end)) {
      await pullToRefresh(tester);
    }
    expect(find.text('Captain: Online'), findsNothing, reason: 'no longer online');
  }, timeout: const Timeout(Duration(minutes: 5)));
}
