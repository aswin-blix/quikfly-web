// S3 (docs/interconnect-test-plan.md): a vehicle owner joins through QuikFly Partner's real screens while staff review
// in admin (played through /admin, the calls the admin panel makes). Every section is filled on screen, staff send one
// back with a note, the partner fixes it and sends again, staff approve, and the partner pays, signs and goes live.
// Each run is a new owner (a new number), because an application only moves forward. Needs the local API first;
// run with tool/e2e.sh partner_onboarding.
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:quikfly/api/vendor_models.dart';
import 'package:quikfly/main_partner.dart' as partner_app;

import 'support/photos.dart';
import 'support/world.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('S3 Partner: register on screen → staff send a section back → fix → approval → fee, agreement, sticker → live', (tester) async {
    await const FlutterSecureStorage().delete(key: 'quikfly.token');
    final picker = FakeImagePicker.install();
    final staff = await ApiActor.staff();
    // A new owner each run: 9 and the last nine digits of the clock.
    final phone = '9${DateTime.now().millisecondsSinceEpoch.toString().substring(4)}';
    final reg = 'TN10EZ${phone.substring(phone.length - 4)}';
    const name = 'E2E Owner Applicant';

    partner_app.main();
    await tapOn(tester, find.text('Get started'));
    await signInOnScreen(tester, phone, name: name);

    // A new partner goes straight from the OTP to the first section.
    await pumpUntil(tester, find.text('Save & continue'), what: 'the first section (City & vehicle details)');
    await tapOn(tester, find.byWidgetPredicate((w) => w is DropdownButtonFormField));
    await tapOn(tester, find.text('Chennai').last);
    await tapOn(tester, find.text('Car (cab or outstation)'));
    await tapOn(tester, find.text('Petrol or diesel'));
    await enterField(tester, 'Vehicle registration number', reg);
    await pickTodayOrDefault(tester);
    await saveSection(tester, 'City & vehicle details');

    // The rest from the checklist.
    await openSection(tester, 'Profile photo');
    await tapOn(tester, find.text('Gallery'));
    await saveSection(tester, 'Profile photo');

    await openSection(tester, 'Bank account details');
    await enterField(tester, 'Account number', '112233445566');
    await enterField(tester, 'Confirm account number', '112233445566');
    await enterField(tester, 'IFSC', 'HDFC0001234');
    await saveSection(tester, 'Bank account details');

    await openSection(tester, 'Vehicle registration certificate');
    await pickTodayOrDefault(tester);
    await tapOn(tester, find.text('Gallery'));
    await saveSection(tester, 'Vehicle registration certificate');

    await openSection(tester, 'Vehicle insurance');
    await enterField(tester, 'Insurance company', 'E2E General');
    await enterField(tester, 'Policy number', 'E2E-300400');
    await pickTodayOrDefault(tester);
    await tapOn(tester, find.text('Gallery'));
    await saveSection(tester, 'Vehicle insurance');

    await openSection(tester, 'Vehicle audit');
    await pickTodayOrDefault(tester);
    await tapOn(tester, find.text('Morning (9 AM to 1 PM)'));
    await saveSection(tester, 'Vehicle audit');
    expect(picker.picks, 3, reason: 'a photo for the face, the RC and the insurance');

    // Submit.
    await tapOn(tester, find.text('Submit application'));
    await pumpUntil(tester, find.textContaining('Your application is with QuikFly for review'), what: 'submitted');

    // Staff find it and send the insurance back with a note.
    final me = await ApiActor.person(phone);
    final mine = await me.call('GET', '/vendor') as Map<String, dynamic>;
    final vid = (mine['application']?['id'] ?? mine['id']) as String;
    final detail = await staff.call('GET', '/admin/vendors/$vid') as Map<String, dynamic>;
    expect(jsonString(detail), contains(reg), reason: 'staff see the registration the partner typed');
    for (final s in ['vehicle', 'photo', 'bank', 'rc', 'audit']) {
      await staff.call('POST', '/admin/vendors/$vid/sections/$s', {'decision': 'approve'});
    }
    const note = 'The policy number is hard to read; please retake the photo.';
    await staff.call('POST', '/admin/vendors/$vid/sections/insurance', {'decision': 'changes', 'note': note});
    await staff.call('POST', '/admin/vendors/$vid/review', {'decision': 'changes'});

    // The partner sees what to fix, and was told.
    await refreshUntil(tester, find.textContaining('QuikFly asked for a few changes'), what: 'the changes banner');
    expect(find.text('Needs changes'), findsOneWidget, reason: 'only the insurance');
    expect(find.text(note), findsOneWidget, reason: "staff's note on the checklist");
    final inbox = await me.call('GET', '/me/notifications');
    expect(jsonString(inbox), contains('needs changes'), reason: "the partner's inbox has the request");

    await openSection(tester, 'Vehicle insurance');
    expect(find.text('QuikFly asked: $note'), findsOneWidget);
    await tapOn(tester, find.text('Gallery'));
    await saveSection(tester, 'Vehicle insurance');
    await tapOn(tester, find.text('Send again'));
    await pumpUntil(tester, find.textContaining('Your application is with QuikFly for review'), what: 'sent again');

    // Staff approve the fix and the application.
    await staff.call('POST', '/admin/vendors/$vid/sections/insurance', {'decision': 'approve'});
    await staff.call('POST', '/admin/vendors/$vid/review', {'decision': 'approve'});
    await refreshUntil(tester, find.text('Approved! Finish these steps to go live.'), what: 'approved');

    // Onboarding: the fee (when there is one), the agreement, the sticker request.
    if (find.textContaining('joining fee · done').evaluate().isEmpty && find.text('No joining fee').evaluate().isEmpty) {
      await tapOn(tester, find.text('Payment'));
      await tapOn(tester, find.textContaining('Pay ₹'));
      await pumpUntil(tester, find.textContaining('joining fee · done'), what: 'the fee paid');
    }
    await tapOn(tester, find.text('Partner & vehicle agreement'));
    await enterField(tester, 'Your full name (as your signature)', name);
    await tapOn(tester, find.text('I have read and accept this agreement'));
    await tapOn(tester, find.text('Accept agreement'));
    await pumpUntil(tester, find.text('Accepted'), what: 'the agreement accepted');
    await tapOn(tester, find.text('Vehicle sticker & paint'));
    await tapOn(tester, find.text('Request a slot'));
    await pumpUntil(tester, find.textContaining('Requested · QuikFly will call you'), what: 'the sticker requested');

    // Staff fix the sticker: the partner is live, and the app opens the partner's dashboard.
    await staff.call('POST', '/admin/vendors/$vid/sticker');
    await refreshUntil(tester, find.text('Vehicles'), what: "the live partner's tabs");
    await tapOn(tester, find.text('Vehicles'));
    await pumpUntil(tester, find.textContaining(VendorRules.formatReg(reg)), what: 'the live vehicle');
    final after = await staff.call('GET', '/admin/vendors/$vid') as Map<String, dynamic>;
    expect(jsonString(after), contains('"active"'), reason: 'admin shows the partner live');
    expect(jsonString(await me.call('GET', '/me/notifications')), contains("You're live on QuikFly"), reason: 'told they are live');
  }, timeout: const Timeout(Duration(minutes: 6)));
}

/// Types into the form field labelled [label], scrolling to it first (long forms build lazily).
Future<void> enterField(WidgetTester tester, String label, String text) async {
  final field = find.widgetWithText(TextField, label);
  if (field.evaluate().isEmpty) await scrollTo(tester, field);
  await tester.ensureVisible(field.first);
  await tester.pump(const Duration(milliseconds: 200));
  await tester.enterText(field.first, text);
  await tester.pump(const Duration(milliseconds: 200));
}

/// Opens a checklist section by its name.
Future<void> openSection(WidgetTester tester, String label) async {
  await tapOn(tester, find.text(label));
  await pumpUntil(tester, find.text('Save & continue'), what: label);
}

/// Saves a section and waits for the checklist again.
Future<void> saveSection(WidgetTester tester, String label) async {
  await tapOn(tester, find.text('Save & continue'));
  await pumpUntil(tester, find.text('Partner registration'), what: 'the checklist after saving $label');
}

/// Opens the form's date field and takes the date the picker suggests (each field suggests a valid one).
Future<void> pickTodayOrDefault(WidgetTester tester) async {
  await tapOn(tester, find.text('Choose a date'));
  await tapOn(tester, find.text('OK'));
}

/// Pulls the checklist down until [finder] shows (staff decisions arrive on refresh, as for a person).
Future<void> refreshUntil(WidgetTester tester, Finder finder, {required String what}) async {
  for (var i = 0; i < 8 && finder.evaluate().isEmpty; i++) {
    await pullToRefresh(tester);
    await firstOf(tester, [finder], timeout: const Duration(seconds: 2));
  }
  await pumpUntil(tester, finder, what: what, timeout: const Duration(seconds: 3));
}

String jsonString(Object? json) => jsonEncode(json);
