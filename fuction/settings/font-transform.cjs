'use strict';
const STYLES=[
{name:'Negrita',upper:0x1D400,lower:0x1D41A},
{name:'Cursiva',upper:0x1D434,lower:0x1D44E},
{name:'Negrita cursiva',upper:0x1D468,lower:0x1D482},
{name:'Fraktur',upper:0x1D504,lower:0x1D51E},
{name:'Doble trazo',upper:0x1D538,lower:0x1D552},
{name:'Sans negrita',upper:0x1D5D4,lower:0x1D5EE},
{name:'Monoespaciada',upper:0x1D670,lower:0x1D68A},
{name:'Ancho completo',upper:0xFF21,lower:0xFF41},
{name:'Circundada',upper:0x24B6,lower:0x24D0},
{name:'Mayúsculas en recuadro',upper:0x1F150,lower:0x1F150}
];
function transformar(texto,numero){
 const estilo=STYLES[numero-1]; if(!estilo) throw new RangeError('FUENTE_INVALIDA');
 return Array.from(String(texto),caracter=>{
  const c=caracter.codePointAt(0);
  const letra=caracter;
  const especiales={
   'Cursiva':{'H':'ℋ','h':'ℎ'},
   'Fraktur':{'C':'ℭ','H':'ℌ','I':'ℑ','R':'ℜ','Z':'ℨ'},
   'Doble trazo':{'A':'ℂ','B':'ℬ','C':'ℭ','H':'ℍ','N':'ℕ','P':'ℙ','Q':'ℚ','R':'ℝ','Z':'ℤ','e':'ℯ','g':'ℊ','h':'ℎ','o':'ℴ'}
  };
  const especial=especiales[estilo.name]?.[letra];
  if(especial) return especial;
  if(c>=65&&c<=90) return String.fromCodePoint(estilo.upper+c-65);
  if(c>=97&&c<=122) return String.fromCodePoint(estilo.lower+c-97);
  if(estilo.name==='Ancho completo'&&c===32) return '\u3000';
  return caracter;
 }).join('');
}
function catalogo(ejemplo='Esdeath-BOT'){
 return STYLES.map((estilo,i)=>({numero:i+1,nombre:estilo.name,muestra:transformar(ejemplo,i+1)}));
}
module.exports={STYLES,transformar,catalogo};
