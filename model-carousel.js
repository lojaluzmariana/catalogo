/* Fotos, modelo e preços mudam em conjunto, e somente quando o cliente toca nas setas
   ou escolhe na lista. Nada troca sozinho: o modelo exibido é o que vai para o carrinho. */
(function(){'use strict';
const selector='[data-card-variant],[data-lm-card-variant]';
const cardOf=s=>s.closest('.product,[data-product-card]');
function entries(s){return [...s.options].filter(o=>o.value&&o.dataset.modelPhoto==='1').sort((a,b)=>(Number(b.dataset.modelSales)||0)-(Number(a.dataset.modelSales)||0));}
function update(s){const count=cardOf(s)?.querySelector('[data-model-counter]');if(!count)return;const items=entries(s),index=items.findIndex(o=>o.value===s.value),text=(index<0?'—':index+1)+' / '+items.length;if(count.textContent!==text)count.textContent=text;}
function updateAll(){document.querySelectorAll(selector).forEach(update);}
function step(s,direction){const list=entries(s);if(list.length<2)return;const index=list.findIndex(o=>o.value===s.value);s.value=list[index<0?(direction>0?0:list.length-1):(index+direction+list.length)%list.length].value;s.dispatchEvent(new Event('change',{bubbles:true}));updateAll();}
function scan(){for(const s of document.querySelectorAll(selector)){const card=cardOf(s);if(!card)continue;const list=entries(s);let controls=card.querySelector('.model-carousel-controls,.lm-photo-controls');if(list.length<2){if(controls)controls.hidden=true;continue;}
 if(!controls){const image=card.querySelector('.product-image');if(!image)continue;let wrap=image.parentElement;if(!wrap.classList.contains('model-visual')){wrap=document.createElement('div');wrap.className='model-visual';image.before(wrap);wrap.append(image);}controls=document.createElement('div');controls.className='model-carousel-controls';controls.innerHTML='<button type="button" data-model-prev aria-label="Modelo anterior">‹</button><span data-model-counter></span><button type="button" data-model-next aria-label="Próximo modelo">›</button>';wrap.append(controls);}
 controls.hidden=false;
 // As setas do catálogo completo seguem a mesma ordem de modelos.
 for(const [name,direction] of [['[data-carousel-prev]',-1],['[data-carousel-next]',1]]){const button=controls.querySelector(name);if(button&&!button.dataset.modelBound){button.dataset.modelBound='1';button.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();const current=card.querySelector(selector);if(current)step(current,direction);},true);}}
 const span=controls.querySelector('span');if(span)span.dataset.modelCounter='';
 update(s);
 }}
document.addEventListener('click',e=>{const button=e.target.closest('[data-model-prev],[data-model-next]');if(!button)return;const s=button.closest('.product,[data-product-card]')?.querySelector(selector);if(!s)return;e.preventDefault();e.stopPropagation();step(s,button.hasAttribute('data-model-prev')?-1:1);});
document.addEventListener('change',e=>{if(e.target.matches?.(selector))requestAnimationFrame(updateAll);});
let queued=false;new MutationObserver(()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;scan();});}).observe(document.body,{childList:true,subtree:true});
scan();
})();
