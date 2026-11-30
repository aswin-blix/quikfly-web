// S8b (docs/interconnect-test-plan.md): what staff change in admin reaches the customer app when it comes back to the
// front (main.dart re-reads /config on resume). Staff (through /admin, the calls the admin panel makes) pause Holidays
// and add a coupon: the app's home drops the Holidays tile and its Offers tab lists the coupon. Staff undo both: the
// tile is back and the coupon gone. Everything is put back at the end, whatever happens. Needs the local API and
// world.mjs first; run with tool/e2e.sh admin_controls.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:quikfly/main.dart' as app;

import 'support/world.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('S8b QuikFly: a paused service and a new offer reach the app when it comes back to the front', (tester) async {
    final owner = await ApiActor.staff();
    final title = 'E2E app offer ${DateTime.now().millisecondsSinceEpoch % 1000000}';
    final code = 'E2EAPP${DateTime.now().millisecondsSinceEpoch % 100000}';
    String? offerId;
    addTearDown(() async {
      await owner.call('PATCH', '/admin/settings', {'serviceTours': true}).catchError((_) => null);
      if (offerId != null) await owner.call('DELETE', '/admin/catalog/offer/$offerId').catchError((_) => null);
    });

    final holidays = find.text('Tour Packages');
    app.main();
    await pumpUntil(tester, holidays, what: 'the Holidays tile on home');

    // Staff: Holidays paused, and a coupon for every service.
    await owner.call('PATCH', '/admin/settings', {'serviceTours': false});
    final made = await owner.call('POST', '/admin/catalog/offer', {
      'active': true,
      'data': {
        'code': code, 'title': title, 'description': 'Made by the interconnect test; removed at the end.', 'service': 'all',
        'percent': 10, 'maxDiscount': 50, 'minAmount': 100, 'hue': 40,
      },
    }) as Map<String, dynamic>;
    offerId = (made['id'] ?? made['item']?['id']) as String;

    // The app goes to the background and comes back, as a person switching apps: it re-reads /config.
    await backAndFront(tester, until: holidays, gone: true, what: 'the Holidays tile to go');
    await tapOn(tester, find.text('Offers'));
    await scrollTo(tester, find.text(title));
    await pumpUntil(tester, find.text(title), what: 'the new offer in the Offers tab');

    // Staff undo both: back to the front, the tile returns and the offer goes.
    await owner.call('PATCH', '/admin/settings', {'serviceTours': true});
    await owner.call('DELETE', '/admin/catalog/offer/$offerId');
    offerId = null;
    await backAndFront(tester, until: find.text(title), gone: true, what: 'the offer to go');
    await tapOn(tester, find.text('Home'));
    await pumpUntil(tester, holidays, what: 'the Holidays tile back');
  }, timeout: const Timeout(Duration(minutes: 4)));
}

/// Sends the app to the background and back until [until] has gone (or shows): the API caches settings and the
/// catalog for 30 s, so the first return may still read the old ones.
Future<void> backAndFront(WidgetTester tester, {required Finder until, required bool gone, required String what}) async {
  final end = DateTime.now().add(const Duration(seconds: 50));
  bool done() => gone ? until.evaluate().isEmpty : until.evaluate().isNotEmpty;
  while (!done() && DateTime.now().isBefore(end)) {
    // Away and back in one go: no frames come while the app is paused, so nothing is pumped in between.
    for (final s in [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused,
                     AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
      tester.binding.handleAppLifecycleStateChanged(s);
    }
    final next = DateTime.now().add(const Duration(seconds: 4));
    while (!done() && DateTime.now().isBefore(next)) {
      await tester.pump(const Duration(milliseconds: 300));
    }
  }
  if (!done()) throw TestFailure('Timed out waiting for $what. On screen: ${screenTexts()}');
}
