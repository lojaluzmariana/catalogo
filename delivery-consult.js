/* Estimativa de frete por CEP na vitrine. Usa a mesma tarifa da finalização (LMDelivery.fee). */
(function(root){'use strict';
const ORIGIN='Rua Alice Medeiros, São José, Macaíba-RN, CEP 59280-670, Brasil';
async function json(url){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);try{const r=await fetch(url,{signal:controller.signal,headers:{Accept:'application/json'}});if(!r.ok)throw new Error('HTTP '+r.status);return await r.json();}finally{clearTimeout(timer);}}
const point=(lat,lon)=>lat!=null&&lon!=null&&lat!==''&&lon!==''&&Number.isFinite(Number(lat))&&Number.isFinite(Number(lon))?{lat:Number(lat),lon:Number(lon)}:null;
async function photon(text){try{const c=(await json('https://photon.komoot.io/api/?limit=1&q='+encodeURIComponent(text)))?.features?.[0]?.geometry?.coordinates;return Array.isArray(c)?point(c[1],c[0]):null;}catch{return null;}}
async function nominatim(params){try{const row=(await json('https://nominatim.openstreetmap.org/search?'+new URLSearchParams({format:'jsonv2',limit:'1',country:'Brazil',...params})))?.[0];return row?point(row.lat,row.lon):null;}catch{return null;}}
async function locate(d){
 const base={city:d.city||'',state:d.state||''};
 if(d.street){const a=await nominatim({...base,street:d.street,postalcode:d.cep})||await photon([d.street,d.neighborhood,d.city,d.state,'Brasil'].filter(Boolean).join(', '))||await nominatim({...base,street:d.street});if(a)return a;}
 return point(d.location?.coordinates?.latitude,d.location?.coordinates?.longitude)||await nominatim(base);
}
async function address(cep){try{return await json('https://brasilapi.com.br/api/cep/v2/'+cep);}catch{const v=await json('https://viacep.com.br/ws/'+cep+'/json/');if(v.erro||!v.localidade)throw new Error('CEP não encontrado');return {street:v.logradouro,neighborhood:v.bairro,city:v.localidade,state:v.uf};}}
/* Retorna {place, uf, km, fee, arrange}. arrange = entrega a combinar, via Correios (ver LMDelivery.motoboy). */
async function quote(cep){
 const d=await address(cep);
 const result={place:[d.neighborhood,d.city].filter(Boolean).join(', ')+' / '+(d.state||''),uf:d.state||'',km:null,fee:null,arrange:d.state!=='RN'};
 if(result.uf!=='RN')return result;
 const [from,to]=await Promise.all([photon(ORIGIN),locate({...d,cep})]);
 if(!from||!to)return result;
 try{const meters=Number((await json('https://router.project-osrm.org/route/v1/driving/'+from.lon+','+from.lat+';'+to.lon+','+to.lat+'?overview=false'))?.routes?.[0]?.distance);
  if(meters>=50){const km=Math.round(meters/10)/100,fee=root.LMDelivery.fee(km);if(!root.LMDelivery.motoboy(d.state,d.city,km)){result.km=km;result.arrange=true;}else if(Number.isFinite(fee)){result.km=km;result.fee=fee;}}}catch{}
 return result;
}
root.LMDeliveryConsult={quote};
})(globalThis);
