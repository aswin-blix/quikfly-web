// The interconnect tests' other side (docs/interconnect-test-plan.md): the people the screen under test talks to,
// played through the same API calls their own app or admin makes. The world itself is built by
// apps/api/scripts/e2e/world.mjs; these are its fixed people.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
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
  final next = await firstOf(tester, [find.text('Create my account'), find.text('I agree, continue')], timeout: const Duration(seconds: 8));
  if (next == 0) {
    await tester.enterText(find.byType(EditableText).first, name);
    await tapOn(tester, find.text('Create my account'));
  }
  if (next == 1 || await firstOf(tester, [find.text('I agree, continue')], timeout: const Duration(seconds: 5)) == 0) {
    await tapOn(tester, find.text('I agree, continue'));
  }
}
