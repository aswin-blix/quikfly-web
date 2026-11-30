// Google Maps (docs/maps-plan.md): the Dart copies of Place and RoadRoute, and the demo map staying when there's no key.
import 'package:flutter_test/flutter_test.dart';
import 'package:quikfly/api/captain_models.dart' show CityGeo;
import 'package:quikfly/api/models.dart';
import 'package:quikfly/core/env.dart';

void main() {
  test('a Google place keeps its own position; a catalog place falls back to its map point', () {
    final g = Place.fromJson({'id': 'gp_X', 'name': 'Phoenix Marketcity', 'area': 'Velachery', 'x': 42.1, 'y': 73.77, 'lat': 12.9916, 'lng': 80.2167});
    expect(g.latLng.lat, 12.9916);
    expect(g.latLng.lng, 80.2167);
    final old = Place.fromJson({'id': 'p1', 'name': 'Central', 'area': 'Park Town', 'x': 50, 'y': 50});
    expect(old.lat, isNull);
    expect(old.latLng.lat, closeTo(CityGeo.toLatLng(50, 50).lat, 1e-9));
    expect(old.resolve, isFalse);
  });

  test('a Google suggestion is marked to resolve', () {
    final s = Place.fromJson({'id': 'gq:ChIJabc', 'name': 'Vellore Fort', 'area': '', 'x': 0, 'y': 0, 'resolve': true});
    expect(s.resolve, isTrue);
    expect(s.id.substring(MapsRules.suggestionPrefix.length), 'ChIJabc');
  });

  test('a road route parses its path', () {
    final r = RoadRoute.fromJson({'km': 12.3, 'min': 25, 'path': [{'lat': 13.0, 'lng': 80.2}, {'lat': 13.1, 'lng': 80.3}]});
    expect(r.km, 12.3);
    expect(r.min, 25);
    expect(r.path.last.lng, 80.3);
  });

  test('Google Maps is off without the switch, and tests build with no key', () {
    expect(const Settings({}).featureGoogleMaps, isFalse);
    expect(googleMapsKey, isEmpty);
  });
}
