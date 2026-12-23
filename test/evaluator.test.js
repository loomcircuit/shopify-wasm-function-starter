'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluateDeliveryCustomization } = require('../src/evaluator');

function buildSampleInput({ address1 = '123 Main St', countryCode = 'US', subtotal = '120.00', hasAnyTag = false, weight = 500, rules = [] } = {}) {
  return {
    cart: {
      cost: {
        subtotalAmount: { amount: subtotal, currencyCode: 'USD' },
      },
      lines: [
        {
          quantity: 2,
          merchandise: {
            __typename: 'ProductVariant',
            id: 'gid://shopify/ProductVariant/1',
            weight,
            weightUnit: 'GRAMS',
            product: {
              productType: 'Battery Pack',
              hasAnyTag,
            },
          },
        },
      ],
      deliveryGroups: [
        {
          deliveryAddress: {
            address1,
            address2: '',
            city: 'Austin',
            provinceCode: 'TX',
            countryCode,
            zip: '78701',
          },
          deliveryOptions: [
            { handle: 'opt_ground', title: 'UPS Ground', cost: { amount: '9.99', currencyCode: 'USD' } },
            { handle: 'opt_air', title: 'FedEx 2Day Air', cost: { amount: '24.99', currencyCode: 'USD' } },
            { handle: 'opt_usps', title: 'USPS Priority Mail', cost: { amount: '11.50', currencyCode: 'USD' } },
          ],
        },
      ],
    },
    deliveryCustomization: {
      metafield: {
        value: JSON.stringify({ rules }),
      },
    },
  };
}

test('run.graphql query file exists and queries deliveryGroups and metafield config', () => {
  const gqlPath = path.join(__dirname, '..', 'src', 'run.graphql');
  const gql = fs.readFileSync(gqlPath, 'utf8');
  assert.match(gql, /deliveryGroups/);
  assert.match(gql, /deliveryOptions/);
  assert.match(gql, /deliveryCustomization/);
});

test('hides courier methods for PO Box addresses and hazmat-tagged items', () => {
  const input = buildSampleInput({
    address1: 'P.O. Box 4412',
    hasAnyTag: true,
    rules: [
      { action: 'hide', when: { poBoxOnly: true }, match: { titleIncludes: 'UPS' } },
      { action: 'hide', when: { hasRestrictedTag: true }, match: { titleIncludes: 'Air' } },
    ],
  });

  const result = evaluateDeliveryCustomization(input);
  assert.deepEqual(result, {
    operations: [
      { hide: { deliveryOptionHandle: 'opt_ground' } },
      { hide: { deliveryOptionHandle: 'opt_air' } },
    ],
  });
});

test('renames high-value shipping options and moves preferred carrier to rank 0', () => {
  const input = buildSampleInput({
    subtotal: '350.00',
    rules: [
      {
        action: 'rename',
        when: { minSubtotal: 250 },
        match: { titleIncludes: 'UPS Ground' },
        appendSuffix: ' (Signature Required)',
      },
      {
        action: 'move',
        when: { minSubtotal: 250, countryCodes: ['US'] },
        match: { titleIncludes: 'FedEx 2Day Air' },
        rank: 0,
      },
    ],
  });

  const result = evaluateDeliveryCustomization(input);
  assert.deepEqual(result, {
    operations: [
      { rename: { deliveryOptionHandle: 'opt_ground', title: 'UPS Ground (Signature Required)' } },
      { move: { deliveryOptionHandle: 'opt_air', rank: 0 } },
    ],
  });
});

test('hide wins over rename and move for the same delivery option handle', () => {
  const input = buildSampleInput({
    weight: 6000, // 2 * 6000g = 12000g
    rules: [
      { action: 'rename', when: { minWeightGrams: 10000 }, match: { handle: 'opt_air' }, newTitle: 'Heavy Air' },
      { action: 'move', when: { minWeightGrams: 10000 }, match: { handle: 'opt_air' }, rank: 0 },
      { action: 'hide', when: { minWeightGrams: 10000 }, match: { handle: 'opt_air' } },
    ],
  });

  const result = evaluateDeliveryCustomization(input);
  assert.deepEqual(result, {
    operations: [{ hide: { deliveryOptionHandle: 'opt_air' } }],
  });
});

test('returns empty operations safely on malformed or missing metafield JSON', () => {
  const malformed = buildSampleInput();
  malformed.deliveryCustomization.metafield.value = '{not valid json';
  assert.deepEqual(evaluateDeliveryCustomization(malformed), { operations: [] });
  assert.deepEqual(evaluateDeliveryCustomization({}), { operations: [] });
});
