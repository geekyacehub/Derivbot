'use strict';
// One opaque 256-bit token cookie decides who is signed in, so every malformed
// shape must fail closed: this parses the header directly rather than trusting a
// framework helper.
const assert=require('node:assert/strict');
const {parseOpaqueCookie}=require('../server/opaque-cookie.cjs');

const token='a'.repeat(20)+'_-'+'b'.repeat(20)+'x'; // 43 characters from the token alphabet
assert.equal(token.length,43);
assert.equal(parseOpaqueCookie(`other=1; session=${token}; more=2`,'session'),token,'reads one token among other cookies');
assert.equal(parseOpaqueCookie(`session=${token}`,'session'),token);
assert.equal(parseOpaqueCookie(`  session = ${token}  `,'session'),token,'surrounding whitespace is trimmed');

// Every rejection below is a signed-out visitor, not an error to report.
assert.equal(parseOpaqueCookie('','session'),null);
assert.equal(parseOpaqueCookie(`session=${token}`,''),null,'an empty name cannot match');
assert.equal(parseOpaqueCookie(`session=${token}`,'sess ion'),null,'a name outside the token alphabet cannot match');
assert.equal(parseOpaqueCookie(`session=${token}`,'x'.repeat(81)),null,'an oversized name cannot match');
assert.equal(parseOpaqueCookie(`session=${token};session=${token}`,'session'),null,'two matching cookies are ambiguous');
assert.equal(parseOpaqueCookie(`session=${token}; Session=${'b'.repeat(43)}`,'session'),token,'names are compared exactly, so a differently-cased name is another cookie');
assert.equal(parseOpaqueCookie(`session=${'a'.repeat(42)}`,'session'),null,'a 42-character value is not a 256-bit token');
assert.equal(parseOpaqueCookie(`session=${'a'.repeat(44)}`,'session'),null,'a 44-character value is not a 256-bit token');
assert.equal(parseOpaqueCookie(`session=${'a'.repeat(42)}!`,'session'),null,'non-alphabet characters fail closed');
assert.equal(parseOpaqueCookie(`session="${token}"`,'session'),null,'a quoted value is not accepted');
assert.equal(parseOpaqueCookie('session','session'),null,'a cookie without a value is not a token');
assert.equal(parseOpaqueCookie(`other=${token}`,'session'),null,'another cookie is not this one');
assert.equal(parseOpaqueCookie(undefined,'session'),null);
assert.equal(parseOpaqueCookie(null,'session'),null);
assert.equal(parseOpaqueCookie({session:token},'session'),null);
const prefix=`session=${token}; pad=`;
const atLimit=prefix+'p'.repeat(8192-prefix.length);
assert.equal(atLimit.length,8192);
assert.equal(parseOpaqueCookie(atLimit,'session'),token,'a header at the size limit is still parsed');
assert.equal(parseOpaqueCookie(atLimit+'p','session'),null,'one byte past the limit fails closed before parsing');

// It reports the value it found and never a neighbouring cookie's.
assert.equal(parseOpaqueCookie(`session=${'z'.repeat(43)}; other=${'y'.repeat(43)}`,'session'),'z'.repeat(43));
console.log('Opaque cookie parsing checks passed');
