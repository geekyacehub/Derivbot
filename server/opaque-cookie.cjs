'use strict';
// Parse a single opaque 256-bit token cookie. Duplicate, malformed, oversized,
// or non-token values fail closed. The cookie name is supplied by trusted code.
const OPAQUE=/^[A-Za-z0-9_-]{43}$/;
function parseOpaqueCookie(header,name){
 if(typeof header!=='string'||header.length>8192||typeof name!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(name))return null;
 const found=[];
 for(const piece of header.split(';')){
  const i=piece.indexOf('=');
  if(i<0||piece.slice(0,i).trim()!==name)continue;
  found.push(piece.slice(i+1).trim());
 }
 return found.length===1&&OPAQUE.test(found[0])?found[0]:null;
}
module.exports={parseOpaqueCookie};
