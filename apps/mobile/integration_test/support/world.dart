// The interconnect tests' other side (docs/interconnect-test-plan.md): the people the screen under test talks to,
// played through the same API calls their own app or admin makes. The world itself is built by
// apps/api/scripts/e2e/world.mjs; these are its fixed people.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// The local API (the Simulator shares the Mac's network). Tests refuse any other address.
const e2eApi = String.fromEnvironment('API_URL', defaultValue: 'http://127.0.0.1:8787/v1');

class People {
  static const otp = '1234';
  static const captainPhone = '9111100003';
  static const riderPhone = '9111100002';
  static const partnerPhone = '9111100001';
  static const staffEmail = 'e2e-owner@quikfly.test';
  static const staffPassword = 'E2eOwner-12345';
}

/// A client that declares what the current apps can show (parcels, live rides), like the apps do.
const _accept = 'application/json; services=parcel; rides=live';

class ApiActor {
  ApiActor._(this.token);
  final String token;

  static void _localOnly() {
    final host = Uri.parse(e2eApi).host;
    if (host != '127.0.0.1' && host != 'localhost') throw StateError('Interconnect tests run against a local API only, not $e2eApi');
  }

  static Future<ApiActor> person(String phone) async {
    _localOnly();
    final r = await request('POST', '/auth/verify', body: {'phone': phone, 'otp': People.otp});
    return ApiActor._(r['token'] as String);
  }

  static Future<ApiActor> staff() async {
    _localOnly();
    final r = await request('POST', '/admin/auth/login', body: {'email': People.staffEmail, 'password': People.staffPassword});
    return ApiActor._(r['token'] as String);
  }

  Future<dynamic> call(String method, String path, [Object? body]) => request(method, path, body: body, token: token);

  static Future<dynamic> request(String method, String path, {Object? body, String? token}) async {
    final client = HttpClient();
    try {
      final req = await client.openUrl(method, Uri.parse('$e2eApi$path'));
      req.headers.set('Accept', _accept);
      if (token != null) req.headers.set('Authorization', 'Bearer $token');
      if (body != null) {
        req.headers.contentType = ContentType.json;
        req.write(jsonEncode(body));
      }
      final res = await req.close();
      final text = await res.transform(utf8.decoder).join();
      if (res.statusCode >= 300) throw HttpException('$method $path → ${res.statusCode} $text');
      return text.isEmpty ? null : jsonDecode(text);
    } finally {
      client.close();
    }
  }
}

/// QuikFly Captain played through `/driver` (the calls the Captain app makes), for tests of the rider's screens.
/// It pings like the app does, so dispatch counts it as reachable; [tester] keeps the screen under test moving meanwhile.
class CaptainActor {
  CaptainActor._(this.api);
  final ApiActor api;

  static Future<CaptainActor> signIn() async => CaptainActor._(await ApiActor.person(People.captainPhone));

  /// Agrees to the captains' notice if needed, then goes online at a demo location on the city map.
  Future<Map<String, dynamic>> goOnline({required num x, required num y}) async {
    final me = (await api.call('GET', '/driver') as Map<String, dynamic>)['captain'] as Map<String, dynamic>?;
    if (me == null) throw TestFailure('${People.captainPhone} is not a captain: run world.mjs');
    if (me['notice']?['agreedAt'] == null) {
      final notice = await ApiActor.request('GET', '/privacy/captain') as Map<String, dynamic>;
      await api.call('POST', '/driver/notice', {'version': notice['version']});
    }
    // A run that failed half way may have left a ride: give it back so this one starts clean.
    final state = await ping();
    final left = state['ride'] as Map<String, dynamic>?;
    if (left != null) {
      final end = left['phase'] == 'ontrip' ? 'complete' : 'cancel';
      await api.call('POST', '/driver/rides/${left['rideId']}/$end', {'reason': 'rider_asked'}).catchError((_) => null);
    }
    return await api.call('POST', '/driver/duty', {'online': true, 'position': {'x': x, 'y': y}}) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> ping() async => await api.call('POST', '/driver/ping', {}) as Map<String, dynamic>;

  /// Pings every [every] (pumping [tester] in between) until [test] holds for the state; returns that state.
  Future<Map<String, dynamic>> waitFor(WidgetTester tester, bool Function(Map<String, dynamic> state) test,
      {required String what, Duration timeout = const Duration(seconds: 45), Duration every = const Duration(seconds: 2)}) async {
    final end = DateTime.now().add(timeout);
    while (DateTime.now().isBefore(end)) {
      final s = await ping();
      if (test(s)) return s;
      final next = DateTime.now().add(every);
      while (DateTime.now().isBefore(next)) {
        await tester.pump(const Duration(milliseconds: 300));
      }
    }
    throw TestFailure('Timed out waiting for the captain: $what. On screen: ${screenTexts()}');
  }

  Future<Map<String, dynamic>> post(String path, [Object? body]) async => await api.call('POST', '/driver$path', body ?? {}) as Map<String, dynamic>;

  Future<void> goOffline() async => api.call('POST', '/driver/duty', {'online': false}).catchError((_) => null);
}

/// The world's partner, played through `/vendor` (the calls QuikFly Partner makes).
class PartnerActor {
  PartnerActor._(this.api);
  final ApiActor api;

  static Future<PartnerActor> signIn() async => PartnerActor._(await ApiActor.person(People.partnerPhone));

  Future<Map<String, dynamic>> fleet() async => await api.call('GET', '/vendor/fleet') as Map<String, dynamic>;

  /// The world's captain (the driver with the captain's number) as the fleet lists it.
  Future<Map<String, dynamic>> captain() async =>
      ((await fleet())['drivers'] as List).cast<Map<String, dynamic>>().firstWhere((d) => d['phone'] == '+91 ${People.captainPhone}');

  /// The world's car (the live vehicle the captain normally drives).
  Future<Map<String, dynamic>> car() async =>
      ((await fleet())['vehicles'] as List).cast<Map<String, dynamic>>().firstWhere((v) => v['type'] == 'car' && v['status'] == 'active');

  /// Puts the captain on [vehicleId], or takes them off any vehicle with null.
  Future<void> assignCaptain(String? vehicleId) async => api.call('POST', '/vendor/drivers/${(await captain())['id']}/assign', {'vehicleId': vehicleId});
}

/// A counter login for one operator and one city, made by the world's owner (POST /admin/team, role `counter`), as an
/// owner sets up a real counter. A new account each run: the password is shown only once.
Future<ApiActor> counterStaff(ApiActor owner, {required String operatorId, required String city}) async {
  final email = 'e2e-counter-${city.toLowerCase()}-${DateTime.now().microsecondsSinceEpoch}@quikfly.test';
  final made = await owner.call('POST', '/admin/team', {
    'email': email, 'name': 'E2E Counter $city', 'role': 'counter', 'counter': {'operatorId': operatorId, 'city': city.toLowerCase()},
  }) as Map<String, dynamic>;
  final r = await ApiActor.request('POST', '/admin/auth/login', body: {'email': email, 'password': made['password']});
  return ApiActor._(r['token'] as String);
}

/// The world's captain on the admin Captains page (GET /admin/captains).
Future<Map<String, dynamic>> adminCaptain(ApiActor staff) async {
  final caps = ((await staff.call('GET', '/admin/captains') as Map<String, dynamic>)['captains'] as List).cast<Map<String, dynamic>>();
  return caps.firstWhere((c) => '${c['phone']}'.replaceAll(' ', '').endsWith(People.captainPhone),
      orElse: () => throw TestFailure('admin Captains does not list ${People.captainPhone}'));
}

/// A rider books a live cab from Chennai Central (p1) to T. Nagar (p3), as the customer app does; returns the ride.
Future<Map<String, dynamic>> bookLiveRide(ApiActor rider) async {
  final ride = await rider.call('POST', '/rides', {'optionId': 'mini', 'pickupId': 'p1', 'dropId': 'p3', 'payment': 'upi'}) as Map<String, dynamic>;
  if (ride['live']?['phase'] != 'searching') throw TestFailure('The ride is not live (featureLiveDrivers off?): $ride');
  return ride;
}

/// Pulls a list down to refresh it, as a person does.
Future<void> pullToRefresh(WidgetTester tester) async {
  await tester.fling(find.byType(Scrollable).first, const Offset(0, 400), 1200, warnIfMissed: false);
  for (var i = 0; i < 10; i++) {
    await tester.pump(const Duration(milliseconds: 200));
  }
}

/// Pumps until [finder] shows, for up to [timeout] (heartbeats come every few seconds, so waits are real time).
Future<void> pumpUntil(WidgetTester tester, Finder finder, {Duration timeout = const Duration(seconds: 45), String? what}) async {
  final end = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(end)) {
    await tester.pump(const Duration(milliseconds: 300));
    if (finder.evaluate().isNotEmpty) return;
  }
  throw TestFailure('Timed out waiting for ${what ?? finder.describeMatch(Plurality.one)}. On screen: ${screenTexts()}');
}

/// Every text on screen, for a failure message.
String screenTexts() => find.byType(Text).evaluate().map((e) => (e.widget as Text).data ?? (e.widget as Text).textSpan?.toPlainText() ?? '')
    .where((t) => t.trim().isNotEmpty).join(' | ');

/// Scrolls the screen's main list down a step at a time until [finder] is built (long lists build lazily).
Future<void> scrollTo(WidgetTester tester, Finder finder, {int steps = 12}) async {
  for (var i = 0; i < steps && finder.evaluate().isEmpty; i++) {
    final lists = find.byType(Scrollable);
    if (lists.evaluate().isEmpty) break;
    await tester.drag(lists.first, const Offset(0, -300), warnIfMissed: false);
    await tester.pump(const Duration(milliseconds: 300));
  }
}

/// Taps the first match after making sure it's on screen (lists scroll).
Future<void> tapOn(WidgetTester tester, Finder finder) async {
  if (await firstOf(tester, [finder], timeout: const Duration(seconds: 4)) == -1) await scrollTo(tester, finder);
  await pumpUntil(tester, finder);
  // Close the on-screen keyboard first: it covers buttons at the bottom, as it would for a person.
  FocusManager.instance.primaryFocus?.unfocus();
  await tester.pump(const Duration(milliseconds: 600));
  await tester.ensureVisible(finder.first);
  await tester.pump(const Duration(milliseconds: 200));
  // Wait until a tap would land on it (a card still opening, a bar covering the bottom), nudging the list if needed.
  final target = finder.first.hitTestable();
  for (var i = 0; i < 12 && target.evaluate().isEmpty; i++) {
    if (i % 4 == 3 && find.byType(Scrollable).evaluate().isNotEmpty) {
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -120), warnIfMissed: false);
    }
    await tester.pump(const Duration(milliseconds: 250));
  }
  if (target.evaluate().isEmpty) {
    final box = tester.renderObject<RenderBox>(finder.first);
    final hit = HitTestResult();
    tester.binding.hitTestInView(hit, box.localToGlobal(box.size.center(Offset.zero)), tester.view.viewId);
    debugPrint('tapOn: ${finder.describeMatch(Plurality.one)} is covered by ${hit.path.take(8).map((e) => e.target is RenderObject ? '${(e.target as RenderObject).debugCreator}'.split('←').first : e.target.runtimeType).toList()}');
  }
  await tester.tap(finder.first);
  await tester.pump(const Duration(milliseconds: 300));
}

/// Whichever of [finders] shows first (index), or -1 after [timeout].
Future<int> firstOf(WidgetTester tester, List<Finder> finders, {Duration timeout = const Duration(seconds: 30)}) async {
  final end = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(end)) {
    await tester.pump(const Duration(milliseconds: 300));
    for (var i = 0; i < finders.length; i++) {
      if (finders[i].evaluate().isNotEmpty) return i;
    }
  }
  return -1;
}

/// The shared sign-in screens: number, OTP, and the name on a first sign-in; then the main privacy notice if asked.
Future<void> signInOnScreen(WidgetTester tester, String phone, {String name = 'E2E Person'}) async {
  await pumpUntil(tester, find.text('Send OTP'));
  await tester.enterText(find.byType(EditableText).first, phone);
  await tapOn(tester, find.text('Send OTP'));
  await pumpUntil(tester, find.text('Verify & continue'));
  // The fourth digit sends the code by itself (login_screen.dart), as a person typing it sees.
  await tester.enterText(find.byType(EditableText).last, People.otp);
  await tester.pump(const Duration(milliseconds: 300));
  // Then, in whatever order they come: the privacy notice (it covers the whole app, name step included, so a person
  // agrees first) and, for a new number, the name step. Done when neither shows for a few seconds.
  final agree = find.text('I agree, continue'), create = find.text('Create my account');
  for (var round = 0; round < 4; round++) {
    final step = await firstOf(tester, [agree, create], timeout: Duration(seconds: round == 0 ? 8 : 4));
    if (step == -1) break;
    if (step == 0 || agree.evaluate().isNotEmpty) {
      await tapOn(tester, agree);
      await pumpGone(tester, agree);
    } else {
      await tester.enterText(find.widgetWithText(TextField, 'Full name'), name);
      await tapOn(tester, create);
      await pumpGone(tester, create);
    }
  }
}

/// Pumps until [finder] has gone (a screen closing after a tap).
Future<void> pumpGone(WidgetTester tester, Finder finder, {Duration timeout = const Duration(seconds: 15)}) async {
  final end = DateTime.now().add(timeout);
  while (finder.evaluate().isNotEmpty && DateTime.now().isBefore(end)) {
    await tester.pump(const Duration(milliseconds: 300));
  }
  if (finder.evaluate().isNotEmpty) throw TestFailure('Still on screen: ${finder.describeMatch(Plurality.one)}. On screen: ${screenTexts()}');
}
