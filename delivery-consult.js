/* CEP e distância até a loja: o mesmo cálculo para a vitrine e a finalização. */
(function(root){'use strict';
const ORIGIN='Rua Alice Medeiros, São José, Macaíba-RN, CEP 59280-670, Brasil';
async function json(url){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);try{const r=await fetch(url,{signal:controller.signal,headers:{Accept:'application/json'}});if(!r.ok)throw new Error('HTTP '+r.status);return await r.json();}finally{clearTimeout(timer);}}
const point=(lat,lon)=>lat!=null&&lon!=null&&lat!==''&&lon!==''&&Number.isFinite(Number(lat))&&Number.isFinite(Number(lon))?{lat:Number(lat),lon:Number(lon)}:null;
async function photon(text){try{const c=(await json('https://photon.komoot.io/api/?limit=1&q='+encodeURIComponent(text)))?.features?.[0]?.geometry?.coordinates;return Array.isArray(c)?point(c[1],c[0]):null;}catch{return null;}}
async function nominatim(params){try{const row=(await json('https://nominatim.openstreetmap.org/search?'+new URLSearchParams({format:'jsonv2',limit:'1',country:'Brazil',...params})))?.[0];return row?point(row.lat,row.lon):null;}catch{return null;}}
async function locate(d){
 const base={city:d.city||'',state:d.state||''};
 if(d.street){const a=await nominatim({...base,street:[d.number,d.street].filter(Boolean).join(' '),postalcode:d.cep})||await photon([d.street,d.neighborhood,d.city,d.state,'Brasil'].filter(Boolean).join(', '))||await nominatim({...base,street:d.street});if(a)return a;}
 return point(d.location?.coordinates?.latitude,d.location?.coordinates?.longitude)||await nominatim(base);
}
async function address(cep){try{return await json('https://brasilapi.com.br/api/cep/v2/'+cep);}catch{const v=await json('https://viacep.com.br/ws/'+cep+'/json/');if(v.erro||!v.localidade)throw new Error('CEP não encontrado');return {cep,street:v.logradouro,neighborhood:v.bairro,city:v.localidade,state:v.uf};}}
/* Distância de carro, em km, da loja até o endereço. Nulo se não der para calcular. */
async function distance(d){
 const [from,to]=await Promise.all([photon(ORIGIN),locate(d)]);
 if(!from||!to)return null;
 try{const meters=Number((await json('https://router.project-osrm.org/route/v1/driving/'+from.lon+','+from.lat+';'+to.lon+','+to.lat+'?overview=false'))?.routes?.[0]?.distance);return meters>=50?Math.round(meters/10)/100:null;}catch{return null;}
}
/* Retorna {place, uf, km, fee, arrange}. arrange = entrega a combinar, via Correios (ver LMDelivery.motoboy). */
async function quote(cep){
 const d=await address(cep);
 const result={place:[d.neighborhood,d.city].filter(Boolean).join(', ')+' / '+(d.state||''),uf:d.state||'',km:null,fee:null,arrange:d.state!=='RN'};
 if(result.uf!=='RN')return result;
 const km=await distance({...d,cep});
 if(km===null)return result;
 if(!root.LMDelivery.motoboy(d.state,d.city,km)){result.km=km;result.arrange=true;return result;}
 const fee=root.LMDelivery.fee(km);
 if(Number.isFinite(fee)){result.km=km;result.fee=fee;}
 return result;
}
root.LMDeliveryConsult={address,distance,quote};
})(globalThis);
