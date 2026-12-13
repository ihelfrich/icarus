'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const {deriveEconomy} = require('../src/service/economy')

const at = (event, timestamp, extra = {}) => ({event, timestamp, ...extra})

test('summarizes buys and sells into tonnes, cost, receipts and cash flow', () => {
  const events = [
    at('LoadGame', '2026-12-12T09:00:00Z', {FID: 'cmdr-1'}),
    at('Docked', '2026-12-12T09:01:00Z', {StationName: 'Jameson Memorial'}),
    at('MarketBuy', '2026-12-12T09:02:00Z', {Type: 'Gold', Count: 4, BuyPrice: 100, TotalCost: 400}),
    at('MarketSell', '2026-12-12T09:03:00Z', {Type: 'Gold', Count: 4, SellPrice: 150, TotalSale: 600, AvgPricePaid: 100})
  ]
  const result = deriveEconomy(events)
  assert.deepEqual(result.summary, {
    purchaseTransactions: 1,
    saleTransactions: 1,
    purchasedTonnes: 4,
    soldTonnes: 4,
    purchaseCost: 400,
    saleReceipts: 600,
    cashFlow: 200,
    reportedGrossMargin: 200,
    marginSales: 1,
    uncostedSales: 0
  })
  assert.equal(result.transactions.length, 2)
  assert.equal(result.transactions[0].station, 'Jameson Memorial')
})

test('resets totals and transaction history when the commander (FID) changes', () => {
  const events = [
    at('LoadGame', '2026-12-12T09:00:00Z', {FID: 'cmdr-1'}),
    at('MarketBuy', '2026-12-12T09:01:00Z', {Type: 'Gold', Count: 2, TotalCost: 200}),
    at('LoadGame', '2026-12-12T09:05:00Z', {FID: 'cmdr-2'}),
    at('MarketBuy', '2026-12-12T09:06:00Z', {Type: 'Silver', Count: 3, TotalCost: 90})
  ]
  const result = deriveEconomy(events)
  assert.equal(result.summary.purchaseTransactions, 1)
  assert.equal(result.summary.purchasedTonnes, 3)
  assert.equal(result.summary.purchaseCost, 90)
  assert.equal(result.transactions.length, 1)
  assert.equal(result.transactions[0].commodity, 'Silver')
})

test('does not reset when the first LoadGame of the session sets the commander', () => {
  const events = [
    at('LoadGame', '2026-12-12T09:00:00Z', {FID: 'cmdr-1'}),
    at('MarketBuy', '2026-12-12T09:01:00Z', {Type: 'Gold', Count: 2, TotalCost: 200})
  ]
  const result = deriveEconomy(events)
  assert.equal(result.summary.purchaseTransactions, 1)
})

test('falls back to unit price times count when TotalCost/TotalSale is missing', () => {
  const events = [
    at('MarketBuy', '2026-12-12T09:00:00Z', {Type: 'Gold', Count: 5, BuyPrice: 20})
  ]
  const result = deriveEconomy(events)
  assert.equal(result.summary.purchaseCost, 100)
})

test('ignores malformed MarketBuy/MarketSell records (bad count, non-finite totals)', () => {
  const events = [
    at('MarketBuy', '2026-12-12T09:00:00Z', {Type: 'Gold', Count: 0, TotalCost: 0}),
    at('MarketBuy', '2026-12-12T09:01:00Z', {Type: 'Gold', Count: -2, TotalCost: 100}),
    at('MarketBuy', '2026-12-12T09:02:00Z', {Type: 'Gold', Count: 1.5, TotalCost: 100}),
    at('MarketBuy', '2026-12-12T09:03:00Z', {Type: 'Gold', Count: 3, TotalCost: Infinity}),
    at('MarketBuy', '2026-12-12T09:04:00Z', {Type: 'Gold', Count: 3, TotalCost: Number.MAX_SAFE_INTEGER + 10})
  ]
  const result = deriveEconomy(events)
  assert.equal(result.summary.purchaseTransactions, 0)
  assert.equal(result.transactions.length, 0)
})

test('leaves a sale uncosted when AvgPricePaid is absent, zero or non-finite', () => {
  const events = [
    at('MarketSell', '2026-12-12T09:00:00Z', {Type: 'Gold', Count: 2, TotalSale: 200}),
    at('MarketSell', '2026-12-12T09:01:00Z', {Type: 'Gold', Count: 2, TotalSale: 200, AvgPricePaid: 0}),
    at('MarketSell', '2026-12-12T09:02:00Z', {Type: 'Gold', Count: 2, TotalSale: 200, AvgPricePaid: NaN})
  ]
  const result = deriveEconomy(events)
  assert.equal(result.summary.marginSales, 0)
  assert.equal(result.summary.reportedGrossMargin, null)
  assert.equal(result.summary.uncostedSales, 3)
})

test('tracks docked station through Docked/Undocked and clears it on Undocked', () => {
  const events = [
    at('Docked', '2026-12-12T09:00:00Z', {StationName: 'Jameson Memorial'}),
    at('MarketBuy', '2026-12-12T09:01:00Z', {Type: 'Gold', Count: 1, TotalCost: 10}),
    at('Undocked', '2026-12-12T09:02:00Z', {}),
    at('MarketSell', '2026-12-12T09:03:00Z', {Type: 'Gold', Count: 1, TotalSale: 15})
  ]
  const result = deriveEconomy(events)
  const [sell, buy] = result.transactions
  assert.equal(buy.station, 'Jameson Memorial')
  assert.equal(sell.station, null)
})

test('reports coverage and flags truncation when fewer journals were scanned than exist', () => {
  const result = deriveEconomy([], {journals: 3, totalJournals: 10})
  assert.deepEqual(result.coverage, {journals: 3, totalJournals: 10, truncated: true})
})

test('keeps only the most recent 100 transactions, newest first', () => {
  const events = []
  for (let i = 0; i < 120; i++) {
    events.push(at('MarketBuy', `2026-12-12T09:${String(i % 60).padStart(2, '0')}:00Z`, {Type: `Item${i}`, Count: 1, TotalCost: i}))
  }
  const result = deriveEconomy(events)
  assert.equal(result.transactions.length, 100)
  assert.equal(result.transactions[0].commodity, 'Item119')
  assert.equal(result.transactions[99].commodity, 'Item20')
})
