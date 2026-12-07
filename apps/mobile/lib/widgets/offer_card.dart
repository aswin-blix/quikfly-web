// A coupon card on hue artwork, with the code to copy.
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../api/models.dart';
import '../core/format.dart';
import '../core/services.dart';
import '../theme/tokens.dart';
import 'ui.dart';

/// "Up to ₹150 off · min ₹500 · till 31 Dec"
String offerTerms(Offer o) {
  final parts = <String>[
    o.percent >= 100 ? 'Flat ${inr(o.maxDiscount)} off' : '${o.percent}% off up to ${inr(o.maxDiscount)}',
    if (o.minAmount > 0) 'min ${inr(o.minAmount)}',
    if (o.validUntil != null) 'till ${o.validUntil}',
  ];
  return parts.join(' · ');
}

String offerService(Offer o) => o.service == 'all' ? 'All services' : serviceOf(ServiceKey.parse(o.service)).action;

class OfferCard extends StatelessWidget {
  const OfferCard(this.offer, {super.key, this.compact = false});
  final Offer offer;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final o = offer;
    final c = context.qf;
    return Container(
      decoration: BoxDecoration(color: c.surface, border: Border.all(color: c.border), borderRadius: BorderRadius.circular(Brand.radiusPanel)),
      padding: const EdgeInsets.all(16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Row(children: [
          Pill(offerService(o), color: c.fgMuted),
          const Spacer(),
          Icon(Icons.local_offer_outlined, color: c.accent, size: 18),
        ]),
        const SizedBox(height: 10),
        Text(o.title, maxLines: 2, overflow: TextOverflow.ellipsis,
            style: TextStyle(color: c.fgStrong, fontWeight: FontWeight.w500, fontSize: 17, height: 1.25)),
        if (!compact && o.description.isNotEmpty) ...[
          const SizedBox(height: 4),
          Text(o.description, style: TextStyle(color: c.fgMuted, fontSize: 13)),
        ],
        const SizedBox(height: 4),
        Text(offerTerms(o), maxLines: compact ? 1 : 2, overflow: TextOverflow.ellipsis, style: TextStyle(color: c.fgSubtle, fontSize: 12)),
        if (compact) const Spacer() else const SizedBox(height: 12),
        Row(children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: c.accent.withValues(alpha: 0.6)),
            ),
            child: Text(o.code, style: TextStyle(color: c.accent, fontWeight: FontWeight.w500, fontFamily: 'monospace')),
          ),
          const Spacer(),
          TextButton.icon(
            style: TextButton.styleFrom(foregroundColor: c.fgSoft, visualDensity: VisualDensity.compact),
            onPressed: () {
              Clipboard.setData(ClipboardData(text: o.code));
              toast(context, '${o.code} copied. Apply it at checkout.');
            },
            icon: const Icon(Icons.copy, size: 16),
            label: const Text('Copy'),
          ),
        ]),
      ]),
    );
  }
}
