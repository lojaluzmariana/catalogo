/* Busca única da loja: nome, categoria, descrição e modelos.
   Aceita palavras fora de ordem, plural e trocas comuns (terço/terso, Teresinha/Terezinha). */
(function(root){'use strict';
const STOP=new Set(['a','o','as','os','e','de','da','do','das','dos','em','no','na','com','para','pra','por','um','uma']);
const plain=v=>String(v??'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const sound=v=>plain(String(v??'').normalize('NFC').replace(/ç/gi,'s')).replace(/z/g,'s').replace(/c(?=[ei])/g,'s').replace(/s{2,}/g,'s').replace(/ph/g,'f').replace(/y/g,'i');
const singular=w=>w.length>3?w.replace(/s$/,''):w;
function words(query){return String(query??'').split(/[^\p{L}\p{N}]+/u).filter(Boolean).filter(w=>!STOP.has(plain(w))).map(w=>({plain:singular(plain(w)),sound:singular(sound(w))})).filter(w=>w.plain);}
function index(text){return {plain:' '+plain(text),sound:' '+sound(text)};}
// Compara com o começo das palavras, para "ano" não encontrar "Mariano".
function has(ix,w){return ix.plain.includes(' '+w.plain)||ix.sound.includes(' '+w.sound);}
function score(text,list){const ix=index(text);return list.reduce((n,w)=>n+(has(ix,w)?1:0),0);}
/* Peças com todas as palavras; se não houver, as mais parecidas. */
function filter(items,query,textOf){const list=words(query);if(!list.length)return {items:[...items],exact:true};const rows=items.map(item=>({item,n:score(textOf(item),list)}));const full=rows.filter(r=>r.n===list.length);if(full.length)return {items:full.map(r=>({item:r.item,n:score(r.item.name,list)})).sort((a,b)=>b.n-a.n).map(r=>r.item),exact:true};return {items:rows.filter(r=>r.n>0).sort((a,b)=>b.n-a.n).map(r=>r.item),exact:false};}
/* Modelo citado na busca (ex.: "Terezinha" dentro de Santinho de Bolso). */
function variant(variants,query,productName){const base=index(productName),list=words(query).filter(w=>!has(base,w));if(!list.length)return null;const rows=variants.map(v=>({v,n:score(v.name,list)})).filter(r=>r.n>0).sort((a,b)=>b.n-a.n);return rows.length&&(rows.length===1||rows[0].n>rows[1].n)?rows[0].v:null;}
root.LMSearch={words,score,filter,variant};
})(globalThis);
