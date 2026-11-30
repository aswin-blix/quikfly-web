// The ride map on Google Maps (docs/maps-plan.md), used by CityMap when the build has GOOGLE_MAPS_KEY and the owner's
// switch is on. Same inputs as the demo map: places and the vehicle on the city map (x/y), converted to real positions,
// so simulated and live captains move on the real map. The road comes from GET /places/route (cached with the fare).
import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import '../api/captain_models.dart' show CityGeo;
import '../api/models.dart';
import '../state/providers.dart';
import '../theme/tokens.dart';

/// Zoom with one point, and padding (px) when the map fits the trip.
const _singlePointZoom = 14.0, _fitPadding = 48.0;

LatLng _ll(({double lat, double lng}) p) => LatLng(p.lat, p.lng);
LatLng _fromMap(Offset p) => _ll(CityGeo.toLatLng(p.dx, p.dy));

class GoogleCityMap extends ConsumerStatefulWidget {
  const GoogleCityMap({super.key, this.pickup, this.drop, this.stops = const [], this.vehicle, this.vehicleFrom, this.showRoute = false, this.bike = false});
  final Place? pickup, drop;
  final List<Place> stops;
  final Offset? vehicle, vehicleFrom;
  final bool showRoute, bike;

  @override
  ConsumerState<GoogleCityMap> createState() => _GoogleCityMapState();
}

class _GoogleCityMapState extends ConsumerState<GoogleCityMap> {
  GoogleMapController? _map;
  ({String key, List<LatLng> path})? _road;
  String _fitted = '';

  List<Place> get _points => [?widget.pickup, ...widget.stops, ?widget.drop];
  String get _tripKey => _points.map((p) => p.id).join('>');
  String get _routeKey => widget.pickup != null && widget.drop != null ? _tripKey : '';

  @override
  void initState() {
    super.initState();
    _loadRoad();
  }

  @override
  void didUpdateWidget(GoogleCityMap old) {
    super.didUpdateWidget(old);
    _loadRoad();
    _fit();
  }

  Future<void> _loadRoad() async {
    final key = _routeKey;
    if (key.isEmpty || _road?.key == key) return;
    try {
      final r = await ref.read(apiProvider).placeRoute(key.split('>'));
      if (mounted && r != null && key == _routeKey) setState(() => _road = (key: key, path: [for (final p in r.path) _ll(p)]));
    } catch (_) {
      // Straight lines stay; the map still works.
    }
  }

  void _fit() {
    final map = _map, pts = _points;
    if (map == null || pts.isEmpty || _fitted == _tripKey) return;
    _fitted = _tripKey;
    if (pts.length == 1) {
      map.animateCamera(CameraUpdate.newLatLngZoom(_ll(pts.first.latLng), _singlePointZoom));
      return;
    }
    final ll = [for (final p in pts) _ll(p.latLng)];
    double minLat = ll.first.latitude, maxLat = minLat, minLng = ll.first.longitude, maxLng = minLng;
    for (final p in ll) {
      if (p.latitude < minLat) minLat = p.latitude;
      if (p.latitude > maxLat) maxLat = p.latitude;
      if (p.longitude < minLng) minLng = p.longitude;
      if (p.longitude > maxLng) maxLng = p.longitude;
    }
    map.animateCamera(CameraUpdate.newLatLngBounds(LatLngBounds(southwest: LatLng(minLat, minLng), northeast: LatLng(maxLat, maxLng)), _fitPadding));
  }

  @override
  Widget build(BuildContext context) {
    final c = context.qf;
    final dark = Theme.of(context).brightness == Brightness.dark;
    final w = widget;
    final markers = <Marker>{
      if (w.pickup != null)
        Marker(markerId: const MarkerId('pickup'), position: _ll(w.pickup!.latLng), infoWindow: InfoWindow(title: 'Pickup', snippet: w.pickup!.name),
            icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueGreen)),
      for (final (i, s) in w.stops.indexed)
        Marker(markerId: MarkerId('stop$i'), position: _ll(s.latLng), infoWindow: InfoWindow(title: 'Stop ${i + 1}', snippet: s.name),
            icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueAzure)),
      if (w.drop != null)
        Marker(markerId: const MarkerId('drop'), position: _ll(w.drop!.latLng), infoWindow: InfoWindow(title: 'Drop', snippet: w.drop!.name),
            icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueOrange)),
      if (w.vehicle != null)
        Marker(markerId: const MarkerId('vehicle'), position: _fromMap(w.vehicle!), zIndexInt: 2, infoWindow: InfoWindow(title: w.bike ? 'Your bike' : 'Your cab'),
            icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueYellow)),
    };
    final polylines = <Polyline>{
      if (w.showRoute && w.pickup != null && w.drop != null)
        Polyline(polylineId: const PolylineId('route'), color: c.accent, width: 5,
            points: _road?.key == _routeKey ? _road!.path : [for (final p in _points) _ll(p.latLng)]),
      if (w.vehicleFrom != null && w.pickup != null)
        Polyline(polylineId: const PolylineId('approach'), color: c.success.withValues(alpha: 0.5), width: 3,
            patterns: [PatternItem.dash(12), PatternItem.gap(8)], points: [_fromMap(w.vehicleFrom!), _ll(w.pickup!.latLng)]),
    };
    return ClipRRect(
      borderRadius: BorderRadius.circular(Brand.radiusPanel),
      child: GoogleMap(
        initialCameraPosition: const CameraPosition(target: LatLng(CityGeo.centerLat, CityGeo.centerLng), zoom: 12),
        style: dark ? MapStyles.dark : null,
        markers: markers,
        polylines: polylines,
        myLocationButtonEnabled: false,
        mapToolbarEnabled: false,
        zoomControlsEnabled: false,
        // The map sits inside a scrolling page: let it take pans and pinches.
        gestureRecognizers: {Factory<OneSequenceGestureRecognizer>(() => EagerGestureRecognizer())},
        onMapCreated: (m) {
          _map = m;
          _fit();
        },
      ),
    );
  }
}
