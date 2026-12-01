// S4a (docs/interconnect-test-plan.md): QuikFly Captain's screens follow the partner's fleet. Taken off the vehicle in
// QuikFly Partner, the captain is told why and can't go online; put back, they can, and staff and the partner see
// them online. Needs the local API and world.mjs first; run with tool/e2e.sh captain_readiness.
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:quikfly/main_captain.dart' as captain;

import 'support/world.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('S4a Captain: no vehicle → told why, offline; partner assigns → online; staff and partner see it', (tester) async {
    await const FlutterSecureStorage().delete(key: 'quikfly.token');
    final staff = await ApiActor.staff();
    final partner = await PartnerActor.signIn();
    final car = await partner.car();
    final scripted = await CaptainActor.signIn();
    await scripted.goOffline();

    // The partner takes the captain off the car (and the test always puts them back).
    await partner.assignCaptain(null);
    addTearDown(() async {
      await partner.assignCaptain(car['id'] as String).catchError((_) {});
      await scripted.goOffline();
    });

    captain.main();
    await tapOn(tester, find.text('Sign in with your mobile number'));
    await signInOnScreen(tester, People.captainPhone, name: 'E2E Captain');

    // Captain says why, and going online is not offered.
    final why = find.textContaining('No vehicle is assigned to you');
    await pumpUntil(tester, why, what: 'the no-vehicle message');
    expect(find.textContaining('QuikFly Partner'), findsWidgets, reason: 'it says where the owner fixes it');
    if (await firstOf(tester, [find.text('Use a demo location instead')], timeout: const Duration(seconds: 3)) == 0) {
      await tapOn(tester, find.text('Use a demo location instead'));
    }
    final goOnline = find.ancestor(of: find.text('Go online here'), matching: find.byWidgetPredicate((w) => w is ButtonStyleButton));
    if (goOnline.evaluate().isNotEmpty) expect(tester.widget<ButtonStyleButton>(goOnline.first).onPressed, isNull, reason: 'blocked captains cannot go online');
    // Staff see the same reason on the admin Captains page.
    final blocked = await adminCaptain(staff);
    expect('${blocked['blocker']}', contains('No vehicle is assigned'), reason: 'admin shows the same blocker');

    // Checking again while still blocked says so (a tap that changed nothing used to look dead).
    await tapOn(tester, find.text('Check again'));
    await pumpUntil(tester, find.text('Checked just now: nothing has changed yet.'), what: 'the nothing-changed note');
    expect(why, findsOneWidget, reason: 'still blocked');

    // The partner puts them back on the car; Captain checks again.
    await partner.assignCaptain(car['id'] as String);
    await tapOn(tester, find.text('Check again'));
    final ready = await firstOf(tester, [find.text('Read and agree'), find.text('Go online here'), find.text('Use a demo location instead')]);
    expect(ready, isNot(-1), reason: 'ready to go online. On screen: ${screenTexts()}');
    expect(why, findsNothing, reason: 'the message is gone');
    if (ready == 0) {
      await tapOn(tester, find.text('Read and agree'));
      await tapOn(tester, find.text('I agree'));
    }

    // Online at Chennai Central with a demo location.
    if (find.text('Go online here').evaluate().isEmpty) await tapOn(tester, find.text('Use a demo location instead'));
    await tapOn(tester, find.byWidgetPredicate((w) => w is DropdownButtonFormField));
    await tapOn(tester, find.textContaining('Chennai Central').last);
    await tapOn(tester, find.text('Go online here'));
    await pumpUntil(tester, find.text("You're online"), what: 'online');

    // Staff (admin Captains page) and the partner (Drivers tab) see the captain online on the car.
    final online = await adminCaptain(staff);
    expect(online['status'], 'online', reason: 'admin shows them online');
    expect(online['blocker'], isNull, reason: 'admin: nothing stops them');
    expect(online['vehicle']?['id'], car['id'], reason: 'admin: on the car');
    final seen = await partner.captain();
    expect(seen['vehicleId'], car['id'], reason: 'partner fleet: on the car');
    expect(seen['captain']?['status'], 'online', reason: 'partner fleet: online');

    // Offline again: both see it.
    await tapOn(tester, find.text('Go offline'));
    await pumpUntil(tester, find.text("You're offline"));
    expect((await partner.captain())['captain']?['status'], anyOf(isNull, 'offline'), reason: 'partner fleet: offline');
  }, timeout: const Timeout(Duration(minutes: 5)));
}
