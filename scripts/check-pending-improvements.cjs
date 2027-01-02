'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');

const section = (start, end) => {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'No se encontró la sección: ' + start);
  return source.slice(a, b);
};

const ghosts = section("case 'fantasmas': case 'ghosts': {", "case 'ejecutarfantasmas': case 'purga': {");
assert.match(ghosts, /👻 \*FANTASMAS\*/);
assert.match(ghosts, /return `│ \$\{formatoNumeroVE\(i \+ 1, 0\)\}\. @\$\{numero\} · \$\{formatoNumeroVE\(p\.mensajes, 0\)\}`/);
assert.doesNotMatch(ghosts.slice(ghosts.indexOf('const lista ='), ghosts.indexOf('const texto =')), /mensajes/);

const top = section("case 'top': {", "case 'fantasmas': case 'ghosts': {");
assert.match(top, /FALTA UN TEMA/);
assert.match(top, /Ejemplo: \.top amigos/);
assert.match(top, /seleccionarUsuariosAleatorios\(groupMembers, 10\)/);

const promotion = section("if (accionEvento === 'promote') {", "\n      }\n    }\n  } catch (e) {");
assert.match(promotion, /NUEVO ADMIN/);
assert.doesNotMatch(promotion, /image:|caption:/);
assert.match(promotion, /sendMessage\(anu\.id, \{ text: reconocimiento, mentions: \[num\] \}\)/);

const channel = section("case 'canal': case 'canales': {", "case 'serbot': case 'code': case 'repositorio': {");
assert.match(channel, /ESDEATH-BOT/);
assert.doesNotMatch(channel, /VENEBOTS OFICIAL/);

const banall = section("case 'banall': {", "case 'kick' :");
assert.match(banall, /🚫 \*BANALL\*/);
assert.match(banall, /Expulsados:/);
assert.match(banall, /Limpieza completada/);

const anti = section("case 'antifalsos': case 'antifake': {", "case 'advertir': case 'warn': {");
assert.match(anti, /void ejecutarRondaAntiFalsos\(from\)/);

const auto = section("case 'autoaceptar': case 'autoapprove': {", "case 'antifalsos': case 'antifake': {");
assert.match(auto, /config\.groups\[from\] = true/);
assert.match(auto, /config\.groups\[from\] = false/);
assert.match(auto, /revisarSolicitudesAutoAceptar\(from\)/);

assert.match(source, /sock\.ev\.on\('group\.join-request'/);
assert.match(source, /groupRequestParticipantsList\(grupo\)/);
assert.match(source, /groupRequestParticipantsUpdate\(grupo, \[jid\], accion\)/);
assert.match(source, /estado === 'permitido' \? 'approve' : 'reject'/);
assert.match(source, /esperarAutoAceptar\(3000\)/);
assert.match(source, /24 \* 60 \* 60 \* 1000/);
assert.match(source, /cfg\.groups\?\.\[grupo\] === true/);

const restart = section("case 'reiniciar': {", "\n//información");
assert.match(restart, /sendNewMessage: true/);
assert.equal((restart.match(/sendNewMessage: true/g) || []).length, 1);

const updater = section("async function actualizarDesdeGitHub()", "case 'update': case 'actualizar':");
assert.match(updater, /'settings\/Grupo'/);
assert.match(updater, /'session'/);
assert.doesNotMatch(updater, /sendNewMessage: true/);

console.log('OK: mejoras pendientes verificadas estáticamente.');
