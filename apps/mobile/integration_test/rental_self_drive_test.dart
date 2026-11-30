// S9a (docs/interconnect-test-plan.md): a self-drive rental through the customer app's real screens. Staff top up the
// rider's wallet in admin, the rider books a Swift from the wallet (through the API, as the app does, so the pickup is
// within the hour the app lets them start), then on screen takes the five pickup photos and the reading, drives, takes
// the five return photos and the reading, and ends it. Staff settle the deposit (through /admin); the app shows the
// settlement and the deposit back in the wallet. Photos come from the stand-in picker (support/photos.dart). Needs the
// local API and world.mjs first; run with tool/e2e.sh rental_self_drive.
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:quikfly/main.dart' as app;
import 'package:quikfly/screens/trips/trips_screen.dart' show BookingCard;

import 'support/photos.dart';
import 'support/world.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('S9a QuikFly: wallet topped up by staff → rental started and ended on screen → deposit settled back to the wallet', (tester) async {
    await const FlutterSecureStorage().delete(key: 'quikfly.token');
    final picker = FakeImagePicker.install();
    final staff = await ApiActor.staff();
    final rider = await ApiActor.person(People.riderPhone);

    // Staff top up the wallet so a ₹4,335 rental can be paid from it.
    final quote = await ApiActor.request('POST', '/quotes', body: rentalQuoteBody()) as Map<String, dynamic>;
    final total = (quote['total'] as num).toInt();
    var me = await rider.call('GET', '/auth/me') as Map<String, dynamic>;
    final short = total - (me['walletBalance'] as num).toInt();
    if (short > 0) await staff.call('POST', '/admin/customers/${me['id']}/wallet', {'amount': short + 100, 'reason': 'E2E test: rental top-up'});
    final booking = await rider.call('POST', '/bookings', {
      'service': 'rent', 'title': 'Maruti Swift · self-drive', 'subtitle': 'E2E rental', 'payment': 'wallet', 'lines': [], 'quoteId': quote['id'],
    }) as Map<String, dynamic>;
    final bookingId = booking['id'] as String;
    final deposit = (booking['deposit'] as num).toInt();
    final afterBooking = ((await rider.call('GET', '/auth/me') as Map<String, dynamic>)['walletBalance'] as num).toInt();
    var finished = false;
    addTearDown(() async {
      // A failed run mustn't leave a rental waiting in My Trips for the next one.
      if (!finished) await rider.call('POST', '/bookings/$bookingId/cancel', {}).catchError((_) => null);
    });

    // My Trips → the rental → Start rental.
    app.main();
    await tapOn(tester, find.text('My Trips'));
    if (await firstOf(tester, [find.textContaining('Login'), find.text('Maruti Swift · self-drive')], timeout: const Duration(seconds: 8)) == 0) {
      await tapOn(tester, find.textContaining('Login').first);
      await signInOnScreen(tester, People.riderPhone, name: 'E2E Rider');
    }
    await openRental(tester, bookingId);
    await tapOn(tester, find.text('Start rental'));
    await pumpUntil(tester, find.text('Start your rental'), what: 'the pickup checklist');
    await takeFivePhotos(tester);
    await tester.enterText(find.widgetWithText(TextField, 'Odometer (km)'), '24816');
    await tapOn(tester, find.widgetWithText(FilledButton, 'Start rental').hitTestable());
    await pumpUntil(tester, find.text('End rental'), what: 'the rental on trip');
    var rental = await rider.call('GET', '/bookings/$bookingId/rental') as Map<String, dynamic>;
    expect(rental['state'], 'on_trip');
    expect((rental['photos']['pickup'] as List).length, 5, reason: 'five pickup photos reached the API');

    // Back with the car: five more photos, 84 km later, a quarter tank short.
    await tapOn(tester, find.text('End rental'));
    await pumpUntil(tester, find.text('End your rental'), what: 'the return checklist');
    await takeFivePhotos(tester);
    await tester.enterText(find.widgetWithText(TextField, 'Odometer (km)'), '24900');
    await tapOn(tester, find.byWidgetPredicate((w) => w is DropdownButtonFormField<int>));
    await tapOn(tester, find.text('6/8').last);
    await tapOn(tester, find.widgetWithText(FilledButton, 'End rental').hitTestable());
    await pumpUntil(tester, find.textContaining('QuikFly is checking the car'), what: 'returned');
    expect(picker.picks, 10, reason: 'ten photos, five at each end');
    rental = await rider.call('GET', '/bookings/$bookingId/rental') as Map<String, dynamic>;
    expect(rental['state'], 'returned');

    // Staff see what settling deducts (fuel for the quarter tank) and settle with no damage.
    final preview = await staff.call('GET', '/admin/bookings/$bookingId/rental/settlement?damage=0') as Map<String, dynamic>;
    expect(preview['kmDriven'], 84);
    expect((preview['fuelShort'] as num) > 0, isTrue, reason: 'two eighths short');
    await staff.call('POST', '/admin/bookings/$bookingId/rental/settle', {'damage': 0, 'damageNote': ''});
    finished = true;

    // The app: the settlement on the rental screen, and the rest of the deposit back in the wallet.
    for (var i = 0; i < 6 && find.text('Deposit settlement').evaluate().isEmpty; i++) {
      await pullToRefresh(tester);
    }
    await pumpUntil(tester, find.text('Deposit settlement'), what: 'the settlement');
    expect(find.textContaining('84 km driven'), findsOneWidget);
    final settled = await rider.call('GET', '/bookings/$bookingId/rental') as Map<String, dynamic>;
    final back = (settled['settlement']['depositReturned'] as num).toInt();
    expect(back, deposit - (preview['deductions'] as num).toInt());
    me = await rider.call('GET', '/auth/me') as Map<String, dynamic>;
    expect((me['walletBalance'] as num).toInt(), afterBooking + back, reason: 'the deposit came back to the wallet');
    expect((await rider.call('GET', '/bookings/$bookingId') as Map<String, dynamic>)['status'], 'completed');
  }, timeout: const Timeout(Duration(minutes: 5)));
}

/// A 24-hour self-drive Swift from ten minutes from now, India time (the app lets a renter start an hour early).
Map<String, dynamic> rentalQuoteBody() {
  String local(DateTime t) => t.toIso8601String().substring(0, 16);
  final start = DateTime.now().toUtc().add(const Duration(hours: 5, minutes: 30 + 10));
  return {
    'service': 'rent', 'carId': 'rc1', 'mode': 'self', 'start': local(start), 'end': local(start.add(const Duration(hours: 24))),
    'kmPlan': 'limited', 'protection': 'standard', 'doorstep': false,
  };
}

/// Opens the rental's own screen from its card in My Trips. A closed card keeps its details in the tree (hidden under
/// its header), so the card is found by its booking ID and opened by its title when the button can't take a tap.
Future<void> openRental(WidgetTester tester, String bookingId) async {
  final card = find.ancestor(of: find.text(bookingId), matching: find.byType(BookingCard)).first;
  await pumpUntil(tester, card, what: 'the rental in My Trips');
  final button = find.descendant(of: card, matching: find.text('Start rental'));
  if (button.hitTestable().evaluate().isEmpty) {
    await tapOn(tester, find.descendant(of: card, matching: find.text('Maruti Swift · self-drive')));
    await tester.pump(const Duration(milliseconds: 600));
  }
  await tapOn(tester, button);
  await pumpUntil(tester, find.text('Self-drive rental'), what: 'the rental screen');
}

/// Takes the five checklist photos (front, back, both sides, odometer) through the picker.
Future<void> takeFivePhotos(WidgetTester tester) async {
  for (final side in ['Front', 'Back', 'Left side', 'Right side', 'Odometer and fuel gauge']) {
    await tapOn(tester, find.text(side));
    await tester.pump(const Duration(milliseconds: 800));
  }
  await pumpUntil(tester, find.text('5/5 photos'), what: 'all five photos uploaded');
}
