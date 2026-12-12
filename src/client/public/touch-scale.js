(() => {
  if (location.pathname !== '/' && new URLSearchParams(location.search).get('surface') !== 'touch') return
  const key='eliteTouch.textScale.v1'
  const read=()=>{try{const n=Number(localStorage.getItem(key));return n>=0.8&&n<=1.8?n:1}catch{return 1}}
  let scale=read()
  const apply=()=>{document.body.style.zoom=String(scale);const out=document.getElementById('text-size-value');if(out)out.textContent=`${Math.round(scale*100)}%`}
  if (document.body) apply()
  document.addEventListener('DOMContentLoaded',()=>{
    apply()
    for(const button of document.querySelectorAll('[data-text-size]'))button.addEventListener('click',()=>{scale=Math.max(.8,Math.min(1.8,Math.round((scale+Number(button.dataset.textSize))*10)/10));try{localStorage.setItem(key,String(scale))}catch{}apply()})
  })
})()
