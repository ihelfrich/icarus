const fs = require('fs'); const path = require('path');
function readMarket(dir, now = Date.now()) {
  const file = path.join(dir, 'Market.json'); let raw;
  try { const stat = fs.statSync(file); if (stat.size > 8_000_000) throw new Error('oversize'); raw = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return { available:false, reason:'No readable station market export yet. Open a commodity market in Elite.' }; }
  const observed = Date.parse(raw.timestamp || '');
  const items = Array.isArray(raw.Items) ? raw.Items : [];
  const number = v => Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null;
  return { available:true, source:'Elite Market.json', observedAt:Number.isFinite(observed)?new Date(observed).toISOString():null,
    ageMinutes:Number.isFinite(observed)?Math.max(0,Math.floor((now-observed)/60000)):null,
    station:raw.StationName || null, system:raw.StarSystem || null, marketId:raw.MarketID || null,
    items:items.map(x=>({name:x.Name_Localised || x.Name || '', category:x.Category_Localised || x.Category || '',buy:number(x.BuyPrice),sell:number(x.SellPrice),mean:number(x.MeanPrice),stock:number(x.Stock),demand:number(x.Demand),rare:!!x.Rare})).filter(x=>x.name).sort((a,b)=>a.name.localeCompare(b.name)) };
}
module.exports={readMarket};
