const finiteNonnegative = value => typeof value === 'number' && Number.isFinite(value) && value >= 0

function deriveEconomy(events, coverage = {}) {
  let commander = null
  let system = null
  let station = null
  let purchases = 0
  let sales = 0
  let purchaseCost = 0
  let saleReceipts = 0
  let reportedGrossMargin = 0
  let marginSales = 0
  const transactions = []

  for (const event of events) {
    if (event.event === 'LoadGame' && event.FID) {
      if (commander && commander !== event.FID) {
        purchases = sales = purchaseCost = saleReceipts = reportedGrossMargin = marginSales = 0
        transactions.length = 0
        system = station = null
      }
      commander = event.FID
    }
    if (['Location', 'FSDJump', 'CarrierJump'].includes(event.event)) {
      system = event.StarSystem || system
      station = event.Docked ? event.StationName || null : null
    }
    if (event.event === 'Docked') station = event.StationName || null
    if (event.event === 'Undocked') station = null
    if (event.event !== 'MarketBuy' && event.event !== 'MarketSell') continue

    const count = event.Count
    if (!Number.isInteger(count) || count <= 0) continue
    const buy = event.event === 'MarketBuy'
    const unitPrice = buy ? event.BuyPrice : event.SellPrice
    const reportedTotal = buy ? event.TotalCost : event.TotalSale
    const total = finiteNonnegative(reportedTotal) ? reportedTotal
      : finiteNonnegative(unitPrice) ? unitPrice * count : null
    if (total === null || !Number.isSafeInteger(total)) continue
    const basis = !buy && finiteNonnegative(event.AvgPricePaid) && event.AvgPricePaid > 0
      ? event.AvgPricePaid * count : null
    const margin = basis !== null && Number.isSafeInteger(basis) ? total - basis : null
    const commodity = event.Type_Localised || event.Type || 'Unknown commodity'
    const record = {
      timestamp: event.timestamp || null,
      side: buy ? 'buy' : 'sell',
      commodity,
      count,
      unitPrice: finiteNonnegative(unitPrice) ? unitPrice : null,
      total,
      reportedGrossMargin: margin,
      marketId: finiteNonnegative(event.MarketID) ? event.MarketID : null,
      system,
      station,
      blackMarket: !!event.BlackMarket,
      stolen: !!event.StolenGoods,
      illegal: !!event.IllegalGoods
    }
    transactions.push(record)
    if (buy) { purchases += count; purchaseCost += total }
    else {
      sales += count
      saleReceipts += total
      if (margin !== null) { reportedGrossMargin += margin; marginSales++ }
    }
  }

  return {
    source: 'Elite Dangerous journal',
    coverage: { journals: coverage.journals ?? null, totalJournals: coverage.totalJournals ?? null, truncated: coverage.totalJournals > coverage.journals },
    summary: {
      purchaseTransactions: transactions.filter(record => record.side === 'buy').length,
      saleTransactions: transactions.filter(record => record.side === 'sell').length,
      purchasedTonnes: purchases,
      soldTonnes: sales,
      purchaseCost,
      saleReceipts,
      cashFlow: saleReceipts - purchaseCost,
      reportedGrossMargin: marginSales ? reportedGrossMargin : null,
      marginSales,
      uncostedSales: transactions.filter(record => record.side === 'sell' && record.reportedGrossMargin === null).length
    },
    transactions: transactions.slice(-100).reverse()
  }
}

module.exports = { deriveEconomy }
