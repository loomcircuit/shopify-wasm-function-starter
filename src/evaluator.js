'use strict';

const PO_BOX_RE = /\b(?:p\.?\s*o\.?\s*box|post\s+office\s+box|apo|fpo|dpo)\b/i;

const WEIGHT_TO_GRAMS = {
  GRAMS: 1,
  KILOGRAMS: 1000,
  OUNCES: 28.3495,
  POUNDS: 453.592,
};

function safeParseConfig(rawValue) {
  if (!rawValue) return null;
  if (typeof rawValue === 'object' && !Array.isArray(rawValue)) return rawValue;
  if (typeof rawValue !== 'string') return null;
  try {
    const parsed = JSON.parse(rawValue);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function toNumber(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function computeCartMetrics(cart) {
  const subtotal = toNumber(cart?.cost?.subtotalAmount?.amount, 0);
  const lines = Array.isArray(cart?.lines) ? cart.lines : [];
  let totalWeightGrams = 0;
  let hasRestrictedTag = false;
  const productTypes = new Set();

  for (const line of lines) {
    const qty = Math.max(0, toNumber(line?.quantity, 0));
    const merch = line?.merchandise;
    if (!merch) continue;
    const unitFactor = WEIGHT_TO_GRAMS[String(merch.weightUnit || 'GRAMS').toUpperCase()] || 1;
    totalWeightGrams += toNumber(merch.weight, 0) * unitFactor * qty;
    if (merch.product?.hasAnyTag === true) {
      hasRestrictedTag = true;
    }
    if (typeof merch.product?.productType === 'string' && merch.product.productType.trim()) {
      productTypes.add(merch.product.productType.trim().toLowerCase());
    }
  }

  return { subtotal, totalWeightGrams, hasRestrictedTag, productTypes };
}

function matchesCondition(condition, metrics, address) {
  if (!condition || typeof condition !== 'object') return false;

  if (condition.poBoxOnly === true) {
    const addrText = `${address?.address1 || ''} ${address?.address2 || ''}`;
    if (!PO_BOX_RE.test(addrText)) return false;
  }

  if (condition.hasRestrictedTag === true && !metrics.hasRestrictedTag) {
    return false;
  }

  if (typeof condition.minSubtotal === 'number' && metrics.subtotal < condition.minSubtotal) {
    return false;
  }

  if (typeof condition.maxSubtotal === 'number' && metrics.subtotal > condition.maxSubtotal) {
    return false;
  }

  if (typeof condition.minWeightGrams === 'number' && metrics.totalWeightGrams < condition.minWeightGrams) {
    return false;
  }

  if (Array.isArray(condition.countryCodes) && condition.countryCodes.length > 0) {
    const cc = String(address?.countryCode || '').toUpperCase();
    const allowed = condition.countryCodes.map((c) => String(c).toUpperCase());
    if (!allowed.includes(cc)) return false;
  }

  if (Array.isArray(condition.provinceCodes) && condition.provinceCodes.length > 0) {
    const pc = String(address?.provinceCode || '').toUpperCase();
    const allowed = condition.provinceCodes.map((p) => String(p).toUpperCase());
    if (!allowed.includes(pc)) return false;
  }

  if (Array.isArray(condition.productTypes) && condition.productTypes.length > 0) {
    const matched = condition.productTypes.some((pt) => metrics.productTypes.has(String(pt).toLowerCase()));
    if (!matched) return false;
  }

  return true;
}

function optionMatchesTarget(option, match) {
  if (!option || !match || typeof match !== 'object') return false;
  const title = String(option.title || '').toLowerCase();
  if (typeof match.titleIncludes === 'string' && match.titleIncludes.trim()) {
    return title.includes(match.titleIncludes.trim().toLowerCase());
  }
  if (typeof match.titleEquals === 'string' && match.titleEquals.trim()) {
    return title === match.titleEquals.trim().toLowerCase();
  }
  if (typeof match.handle === 'string' && match.handle.trim()) {
    return option.handle === match.handle.trim();
  }
  return false;
}

/**
 * Pure Shopify Delivery Customization evaluator matching the purchase.delivery-customization.run contract.
 * Conflict precedence: hide > rename / move (hidden options are never renamed or moved).
 */
function evaluateDeliveryCustomization(input) {
  const config = safeParseConfig(input?.deliveryCustomization?.metafield?.value);
  if (!config || !Array.isArray(config.rules) || config.rules.length === 0) {
    return { operations: [] };
  }

  const cart = input?.cart || {};
  const metrics = computeCartMetrics(cart);
  const deliveryGroups = Array.isArray(cart.deliveryGroups) ? cart.deliveryGroups : [];

  const hiddenHandles = new Set();
  const renameByHandle = new Map();
  const moveByHandle = new Map();

  for (const group of deliveryGroups) {
    const address = group?.deliveryAddress || {};
    const options = Array.isArray(group?.deliveryOptions) ? group.deliveryOptions : [];

    for (const rule of config.rules) {
      if (!rule || typeof rule !== 'object') continue;
      if (!matchesCondition(rule.when, metrics, address)) continue;

      for (const option of options) {
        if (!option?.handle) continue;
        if (!optionMatchesTarget(option, rule.match)) continue;

        if (rule.action === 'hide') {
          hiddenHandles.add(option.handle);
        } else if (rule.action === 'rename') {
          let nextTitle = option.title || '';
          if (typeof rule.newTitle === 'string' && rule.newTitle.trim()) {
            nextTitle = rule.newTitle.trim();
          } else if (typeof rule.appendSuffix === 'string' && rule.appendSuffix) {
            nextTitle = `${nextTitle}${rule.appendSuffix}`;
          }
          if (nextTitle && nextTitle !== option.title) {
            renameByHandle.set(option.handle, nextTitle);
          }
        } else if (rule.action === 'move' && Number.isInteger(rule.rank) && rule.rank >= 0) {
          moveByHandle.set(option.handle, rule.rank);
        }
      }
    }
  }

  const operations = [];

  for (const handle of hiddenHandles) {
    operations.push({ hide: { deliveryOptionHandle: handle } });
  }

  for (const [handle, title] of renameByHandle.entries()) {
    if (hiddenHandles.has(handle)) continue;
    operations.push({ rename: { deliveryOptionHandle: handle, title } });
  }

  for (const [handle, rank] of moveByHandle.entries()) {
    if (hiddenHandles.has(handle)) continue;
    operations.push({ move: { deliveryOptionHandle: handle, rank } });
  }

  return { operations };
}

module.exports = {
  evaluateDeliveryCustomization,
  computeCartMetrics,
};
