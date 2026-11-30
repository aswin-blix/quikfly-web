// S1 (docs/interconnect-test-plan.md): a live ride through QuikFly Captain's real screens, with the rider, staff and
// the partner played through the API. Needs the local API and world.mjs first; run with tool/e2e.sh captain_live_ride.
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:quikfly/main_captain.dart' as captain;

import 'support/world.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('S1 Captain: offer → accept → arrived → PIN → end; the rider, staff and partner see it', (tester) async {
    // Start signed out (the Keychain keeps a login across reinstalls).
    await const FlutterSecureStorage().delete(key: 'quikfly.token');
    final rider = await ApiActor.person(People.riderPhone);
    final staff = await ApiActor.staff();
    final partner = await ApiActor.person(People.partnerPhone);

    captain.main();
    await tapOn(tester, find.text('Sign in with your mobile number'));
    await signInOnScreen(tester, People.captainPhone, name: 'E2E Captain');

    // The captains' own notice, once.
    final first = await firstOf(tester, [find.text('Read and agree'), find.text('Use a demo location instead'), find.text("You're online")]);
    expect(first, isNot(-1), reason: 'Captain home did not load');
    if (first == 0) {
      await tapOn(tester, find.text('Read and agree'));
      await tapOn(tester, find.text('I agree'));
    }

    // Online at Chennai Central with a demo location (no GPS on the Simulator).
    if (await firstOf(tester, [find.text("You're online")], timeout: const Duration(seconds: 3)) == -1) {
      await tapOn(tester, find.text('Use a demo location instead'));
      await tapOn(tester, find.byWidgetPredicate((w) => w is DropdownButtonFormField));
      await tapOn(tester, find.textContaining('Chennai Central').last);
      await tapOn(tester, find.text('Go online here'));
    }
    await pumpUntil(tester, find.text("You're online"), what: 'online');

    // Staff see the captain online.
    final caps = await staff.call('GET', '/admin/captains') as Map<String, dynamic>;
    expect((caps['captains'] as List).any((c) => c['status'] == 'online' || c['status'] == 'idle'), isTrue, reason: 'admin Captains page');

    // The rider books a cab from Chennai Central to T. Nagar.
    final ride = await rider.call('POST', '/rides', {'optionId': 'mini', 'pickupId': 'p1', 'dropId': 'p3', 'payment': 'upi'}) as Map<String, dynamic>;
    expect(ride['live']?['phase'], 'searching');
    final rideId = ride['id'] as String, pin = ride['otp'] as String;
    // A failed run mustn't leave the ride (and the captain) busy for the next one.
    var finished = false;
    addTearDown(() async {
      if (!finished) await rider.call('POST', '/rides/$rideId/cancel').catchError((_) => null);
    });

    // The offer reaches Captain's screen; accept.
    await pumpUntil(tester, find.text('Accept'), what: 'the offer card', timeout: const Duration(seconds: 40));
    expect(find.textContaining('Chennai Central'), findsWidgets, reason: 'the offer names the pickup');
    await tapOn(tester, find.text('Accept'));
    await pumpUntil(tester, find.text("I've arrived"), what: 'arriving');
    final seen = await rider.call('GET', '/rides/$rideId') as Map<String, dynamic>;
    expect(seen['live']['phase'], 'arriving', reason: "the rider sees the captain coming");
    expect(seen['driver']['name'], 'E2E Captain');

    // Arrived; the rider pays; the PIN starts the trip.
    await tapOn(tester, find.text("I've arrived"));
    await pumpUntil(tester, find.text("Rider's PIN"), what: 'the PIN field');
    final booking = await rider.call('POST', '/bookings', {
      'service': 'car', 'title': 'E2E live ride', 'subtitle': 'Chennai Central → T. Nagar', 'payment': 'upi', 'lines': [], 'rideId': rideId,
    }) as Map<String, dynamic>;
    // The PIN box unlocks at the next heartbeat after the rider pays.
    final pinBox = find.widgetWithText(TextField, "Rider's PIN");
    final unlockBy = DateTime.now().add(const Duration(seconds: 30));
    while (!(tester.widget<TextField>(pinBox).enabled ?? true) && DateTime.now().isBefore(unlockBy)) {
      await tester.pump(const Duration(milliseconds: 500));
    }
    await tester.enterText(pinBox, pin);
    await tester.pump(const Duration(milliseconds: 300));
    await tapOn(tester, find.text('Start the trip'));
    await pumpUntil(tester, find.text('End the trip'), what: 'on trip');
    expect((await rider.call('GET', '/bookings/${booking['id']}'))['status'], 'ongoing');

    // End the trip (confirm), then the earnings card.
    await tapOn(tester, find.text('End the trip'));
    await tapOn(tester, find.text('End trip'));
    await pumpUntil(tester, find.textContaining('This trip earns your vehicle'), what: 'the done card');
    await tapOn(tester, find.text('Done'));

    finished = true;
    // Everyone else sees the result.
    expect((await rider.call('GET', '/bookings/${booking['id']}'))['status'], 'completed', reason: 'rider booking');
    final trips = await partner.call('GET', '/vendor/trips') as List;
    expect(trips.any((t) => t['bookingId'] == booking['id']), isTrue, reason: 'partner trips');
    final seenByStaff = await staff.call('GET', '/admin/bookings/${booking['id']}') as Map<String, dynamic>;
    expect('${seenByStaff['status'] ?? seenByStaff['booking']?['status']}', 'completed', reason: 'admin booking');

    // Go offline so the next run starts clean.
    await tapOn(tester, find.text('Go offline'));
    await pumpUntil(tester, find.text("You're offline"));
  }, timeout: const Timeout(Duration(minutes: 6)));
}
