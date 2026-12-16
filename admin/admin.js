// El admin: cambia los textos, los vídeos y las fotos, enseña al lado cómo queda y lo publica.
import { IDIOMAS, escribirContenido, leerContenido, pagina, paginas } from './plantilla.js';
import { conectar } from './github.js';

const $ = (id) => document.getElementById(id);
const LLAVE = 'clave-web-alejandro';
const RAIZ = new URL('../', location.href).href;
const PESO_MAXIMO = 40; // MB por vídeo; con más, GitHub lo rechaza
const ENLACE = /instagram\.com\/(?!share\/)(?:[\w.]+\/)?(?:reels?|p|tv)\/[\w-]+|youtu\.be\/[\w-]{11}|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)[\w-]{11}/;

let repo;                          // conexión con GitHub; sin ella se puede probar, pero no publicar
let datos;                         // contenido.js: vídeos, fotos y contacto
let textos;                        // textos.json
let publicado;                     // los dos, tal como están en la web
let idioma = 'es';
let abierta = 'portada';           // sección desplegada
let ocupado = false;
const nuevos = new Map();          // ruta → archivo que se subirá al publicar
const vistas = new Map();          // ruta → dirección temporal para enseñarlo aquí
const avisos = new WeakMap();      // vídeo → advertencias sobre su archivo
const desplegadas = new WeakSet(); // tarjetas abiertas

const serie = () => JSON.stringify([datos, textos]);
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));

function el(etiqueta, atributos = {}, ...hijos) {
  const n = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(atributos)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...hijos.filter(Boolean));
  return n;
}
const boton = (texto, onclick, atributos) => el('button', { type: 'button', onclick, ...atributos }, texto);
const reloj = (s) => {
  const t = Math.max(0, Math.round(s));
  return Number.isFinite(t) ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` : '';
};

// `remedio`: [texto, acción] para el botón que acompaña al mensaje.
function estado(mensaje, { mal = false, remedio } = {}) {
  $('estado').textContent = mensaje;
  $('estado').className = mal ? 'mal' : '';
  $('remedio').hidden = !remedio;
  [$('remedio').textContent, $('remedio').onclick] = remedio || ['', null];
}

// Después de cada cambio: se guarda el borrador y se rehace la vista previa.
function tocar() {
  const cambios = serie() !== publicado;
  $('publicar').disabled = !cambios || ocupado;
  if (!ocupado) estado(cambios ? 'Cambios sin publicar' : 'Sin cambios');
  refrescar();
}

// ——— Borrador: si se cierra la página, los cambios sin publicar siguen en este navegador
const almacen = {
  abrir() {
    this.db ??= new Promise((ok, mal) => {
      const p = indexedDB.open('admin-web', 1);
      p.onupgradeneeded = () => p.result.createObjectStore('borrador');
      p.onsuccess = () => ok(p.result);
      p.onerror = () => mal(p.error);
    });
    return this.db;
  },
  async hacer(metodo, ...args) {
    try {
      const t = (await this.abrir()).transaction('borrador', metodo === 'get' ? 'readonly' : 'readwrite');
      const p = t.objectStore('borrador')[metodo](...args);
      return await new Promise((ok, mal) => { t.oncomplete = () => ok(p.result); t.onabort = t.onerror = () => mal(t.error); });
    } catch {
      return undefined; // navegación privada o sin espacio: el admin funciona igual, sin borrador
    }
  },
};
function guardarBorrador() {
  if (!publicado || serie() === publicado) return almacen.hacer('delete', 'cambios');
  return almacen.hacer('put', { base: publicado, datos, textos, archivos: [...nuevos.keys()] }, 'cambios');
}
async function recuperarBorrador() {
  const b = await almacen.hacer('get', 'cambios');
  if (!b) {
    almacen.hacer('clear');
    return estado('');
  }
  const recuperar = async () => {
    for (const ruta of b.archivos) {
      const archivo = await almacen.hacer('get', ruta);
      if (archivo) apuntar(ruta, archivo);
    }
    ({ datos, textos } = b);
    pintar();
    tocar();
    estado('He recuperado tus cambios sin publicar.', { remedio: ['Descartarlos', descartar] });
  };
  if (b.base === publicado) return recuperar();
  estado('Tienes cambios a medias, de antes de la última publicación.', { remedio: ['Recuperarlos', recuperar] });
}
function descartar() {
  [datos, textos] = JSON.parse(publicado);
  nuevos.clear();
  almacen.hacer('clear');
  pintar();
  tocar();
}
addEventListener('visibilitychange', () => document.hidden && guardarBorrador());

// ——— Archivos
const vista = (ruta) => vistas.get(ruta) || (/^https?:/.test(ruta) ? ruta : (repo ? `${textos.dominio}/` : RAIZ) + ruta);
function apuntar(ruta, archivo) {
  nuevos.set(ruta, archivo);
  vistas.set(ruta, URL.createObjectURL(archivo));
}
function anadirArchivo(carpeta, nombre, ext, archivo) {
  const base = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'archivo';
  let n = Date.now();
  while (vistas.has(`${carpeta}/${base}-${n.toString(36)}.${ext}`)) n++;
  const ruta = `${carpeta}/${base}-${n.toString(36)}.${ext}`;
  apuntar(ruta, archivo);
  almacen.hacer('put', archivo, ruta);
  return ruta;
}

// Reduce a JPG. Al volver a codificar se borran también los datos de ubicación de la foto.
async function aligerar(fuente, ancho, alto, lado) {
  const k = Math.min(1, lado / Math.max(ancho, alto));
  const lienzo = el('canvas');
  lienzo.width = Math.round(ancho * k);
  lienzo.height = Math.round(alto * k);
  const c = lienzo.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, lienzo.width, lienzo.height);
  c.drawImage(fuente, 0, 0, lienzo.width, lienzo.height);
  const blob = await new Promise((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.86));
  return { blob, ancho: lienzo.width, alto: lienzo.height };
}
const sinExtension = (nombre) => nombre.replace(/^.*\/|\.\w+$/g, '');

async function prepararImagen(archivo, lado = 2000) {
  const img = new Image();
  img.src = URL.createObjectURL(archivo);
  try {
    await img.decode();
  } catch {
    throw new Error(`No puedo abrir «${archivo.name}». Expórtala como JPG o PNG y vuelve a probar.`);
  }
  const { blob, ancho, alto } = await aligerar(img, img.naturalWidth, img.naturalHeight, lado);
  URL.revokeObjectURL(img.src);
  return { imagen: anadirArchivo('fotos', sinExtension(archivo.name), 'jpg', blob), ancho, alto };
}
async function prepararFotograma(video, momento, nombre) {
  if (video.readyState < 2 || Math.abs(momento - video.currentTime) > 0.01) {
    // Safari solo copia un fotograma cuando ya lo ha mostrado en la página.
    const mostrado = new Promise((ok) => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(ok) : pausa(500).then(ok)));
    const listo = new Promise((ok) => video.addEventListener('seeked', ok, { once: true }));
    video.currentTime = momento;
    await Promise.race([listo, pausa(5000)]);
    await Promise.race([mostrado, pausa(1500)]);
  }
  const { blob } = await aligerar(video, video.videoWidth, video.videoHeight, 1600);
  return anadirArchivo('fotos', nombre, 'jpg', blob);
}
// Los iPhone graban en HEVC, que no todos los navegadores leen: se busca en la cabecera del archivo.
async function esHevc(archivo) {
  for (let pos = 0; pos + 16 <= archivo.size;) {
    const b = new DataView(await archivo.slice(pos, pos + 16).arrayBuffer());
    const tipo = String.fromCharCode(...[4, 5, 6, 7].map((i) => b.getUint8(i)));
    let largo = b.getUint32(0);
    if (largo === 1) largo = Number(b.getBigUint64(8));
    if (tipo === 'moov') {
      const fin = largo ? pos + Math.min(largo, 5e6) : archivo.size;
      return /hvc1|hev1/.test(new TextDecoder('latin1').decode(await archivo.slice(pos, fin).arrayBuffer()));
    }
    if (largo < 8) return false;
    pos += largo;
  }
  return false;
}
async function prepararVideo(archivo) {
  const peso = Math.ceil(archivo.size / 1e6);
  if (peso > PESO_MAXIMO) throw new Error(`«${archivo.name}» pesa ${peso} MB y el máximo es ${PESO_MAXIMO}. Corta un fragmento más breve, o súbelo a Instagram o a YouTube y pega aquí el enlace.`);
  const v = el('video', { preload: 'auto', playsinline: true, class: 'apenas-visible' });
  v.muted = true;
  document.body.append(v);
  const nombre = sinExtension(archivo.name);
  const item = {};
  try {
    await new Promise((ok, mal) => { v.onloadedmetadata = ok; v.onerror = mal; v.src = URL.createObjectURL(archivo); });
    if (!v.videoWidth) throw 0;
    // Safari necesita que el vídeo haya arrancado para poder copiar un fotograma.
    await Promise.race([v.play().catch(() => {}), pausa(3000)]);
    v.pause();
    Object.assign(item, { imagen: await prepararFotograma(v, Math.min(1, v.duration / 3), nombre), duracion: reloj(v.duration) });
  } catch {
    throw new Error(`No puedo abrir «${archivo.name}». Expórtalo como MP4 (H.264) y vuelve a probar.`);
  } finally {
    v.remove();
    URL.revokeObjectURL(v.src);
  }
  item.archivo = anadirArchivo('videos', nombre, (archivo.name.match(/\.(\w+)$/)?.[1] || 'mp4').toLowerCase(), archivo);
  if (await esHevc(archivo)) avisos.set(item, 'Está en HEVC, el formato de alta eficiencia del iPhone, y en algunos navegadores no se verá. Expórtalo como MP4 (H.264).');
  return item;
}
async function imagenDeYoutube(enlace) {
  const id = enlace.match(/(?:youtu\.be\/|[?&]v=|shorts\/|embed\/|live\/)([\w-]{11})/)?.[1];
  for (const tamano of id ? ['maxresdefault', 'hqdefault'] : []) {
    const r = await fetch(`https://i.ytimg.com/vi/${id}/${tamano}.jpg`).catch(() => null);
    if (r?.ok) return anadirArchivo('fotos', 'youtube', 'jpg', await r.blob());
  }
  return '';
}

function elegir(tipos, varios, alElegir) {
  const entrada = el('input', { type: 'file', accept: tipos, multiple: varios, class: 'oculto', onchange: () => {
    const archivos = [...entrada.files];
    entrada.remove();
    if (archivos.length) trabajar(() => alElegir(archivos));
  }, oncancel: () => entrada.remove() });
  document.body.append(entrada);
  entrada.click();
}
async function trabajar(tarea) {
  ocupado = true;
  $('publicar').disabled = true;
  estado('Preparando los archivos…');
  let fallo;
  try {
    await tarea();
  } catch (e) {
    fallo = e.message;
  }
  ocupado = false;
  tocar();
  if (fallo) estado(fallo, { mal: true });
}

// ——— Campos
let serieCampos = 0;
function campo(clave, etiqueta, valor, alCambiar, { largo, ayuda, ...atributos } = {}) {
  const id = `campo-${++serieCampos}`;
  const entrada = el(largo ? 'textarea' : 'input', { id, ...(largo ? { rows: 3 } : { type: 'text' }), autocomplete: 'off', ...atributos });
  entrada.value = valor || '';
  entrada.addEventListener('input', () => {
    entrada.removeAttribute('aria-invalid');
    alCambiar(entrada.value.trim(), entrada);
    tocar();
  });
  return el('div', { class: 'campo', 'data-campo': clave }, el('label', { for: id }, etiqueta), entrada, ayuda && el('p', { class: 'nota' }, ayuda));
}
const dato = (objeto, k, clave, etiqueta, opciones) => campo(clave, etiqueta, objeto[k], (v) => { objeto[k] = v; }, opciones);

// Un texto en tres idiomas: se ve y se cambia el del idioma elegido arriba.
function traducible(objeto, k, clave, etiqueta, opciones) {
  if (!objeto[k] || typeof objeto[k] !== 'object') objeto[k] = { es: objeto[k] || '', en: '', fr: '' };
  const t = objeto[k];
  const caja = campo(clave, idioma === 'es' ? etiqueta : `${etiqueta} (${IDIOMAS[idioma].nombre})`, t[idioma], (v) => {
    t[idioma] = v;
    if (idioma === 'es' && (t.en || t.fr) && !caja.querySelector('.traducir')) {
      const ir = (c, nombre) => boton(nombre, () => cambiarIdioma(c, clave), { class: 'enlace' });
      caja.append(el('p', { class: 'nota traducir' }, 'Cámbialo también en ', ir('en', 'inglés'), ' y en ', ir('fr', 'francés'), '.'));
    }
  }, { lang: idioma, placeholder: idioma === 'es' ? '' : t.es, ...opciones });
  return caja;
}
function texto(clave, etiqueta, opciones) {
  const partes = clave.split('.');
  const k = partes.pop();
  return traducible(partes.reduce((o, p) => (o[p] ??= {}), textos), k, clave, etiqueta, opciones);
}
function mostrar(seccion) {
  const casilla = el('input', { type: 'checkbox', checked: !textos.ocultas.includes(seccion), onchange: () => {
    textos.ocultas = textos.ocultas.filter((s) => s !== seccion).concat(casilla.checked ? [] : seccion);
    tocar();
    pintar();
  } });
  return el('label', { class: 'casilla' }, casilla, 'Mostrar esta sección en la web');
}

// ——— Vídeos y fotos
function limpiarEnlace(enlace) {
  if (!ENLACE.test(enlace)) return null;
  // En Instagram, lo que va detrás de «?» solo sirve para rastrear quién compartió el enlace.
  return (/^https?:/.test(enlace) ? enlace : `https://${enlace}`).replace(/(instagram\.com[^?]*)\?.*$/, '$1');
}
const falloDeEnlace = (enlace) => (/instagram\.com\/share\//.test(enlace)
  ? 'Ese enlace es un atajo de Instagram. Ábrelo en el navegador y copia la dirección que aparece arriba.'
  : 'No reconozco ese enlace. Copia la dirección de un reel, de una publicación o de un vídeo de YouTube.');

// La imagen o el vídeo de una tarjeta, con sus botones.
function medio(item, clave) {
  const esFoto = 'pie' in item;
  const cambiar = (cambio) => { Object.assign(item, cambio); tocar(); pintar(); };
  const partes = [];
  if (item.archivo) {
    const src = vista(item.archivo);
    const video = el('video', { controls: true, preload: 'metadata', playsinline: true, crossorigin: /^http/.test(src) && 'anonymous', poster: item.imagen && vista(item.imagen), src });
    const tramo = el('p', { class: 'nota' });
    const entero = boton('Mostrarlo entero', () => extracto({ inicio: 0, fin: 0 }));
    const rotular = () => {
      entero.hidden = !item.inicio && !item.fin;
      tramo.textContent = entero.hidden
        ? `Se ve entero (${item.duracion}).`
        : `Se ve desde ${reloj(item.inicio || 0)} hasta ${item.fin ? reloj(item.fin) : 'el final'} (${item.duracion}).`;
    };
    const extracto = (cambio) => {
      Object.assign(item, cambio);
      if (item.fin && item.fin <= (item.inicio || 0)) delete item.fin;
      if (!item.inicio) delete item.inicio;
      if (!item.fin) delete item.fin;
      item.duracion = reloj((item.fin || video.duration) - (item.inicio || 0));
      tocar();
      rotular();
    };
    const ahora = () => Math.round(video.currentTime * 10) / 10;
    rotular();
    partes.push(video, tramo,
      el('div', { class: 'fila' }, boton('Empezar aquí', () => extracto({ inicio: ahora() })), boton('Terminar aquí', () => extracto({ fin: ahora() })), entero),
      boton('Usar este fotograma como imagen', () => trabajar(async () => cambiar({ imagen: await prepararFotograma(video, video.currentTime || 0.01, sinExtension(item.archivo)) }))));
  } else {
    partes.push(item.imagen ? el('img', { src: vista(item.imagen), alt: '' }) : el('p', { class: 'vacio' }, 'Sin imagen: sirve una captura del vídeo'));
  }
  partes.push(el('div', { class: 'fila' },
    !esFoto && boton(item.archivo ? 'Cambiar el vídeo' : 'Subir un vídeo', () => elegir('video/*', false, async ([f]) => {
      const v = await prepararVideo(f);
      if (avisos.has(v)) avisos.set(item, avisos.get(v)); else avisos.delete(item);
      delete item.inicio;
      delete item.fin;
      cambiar(v);
    })),
    boton(esFoto ? 'Cambiar la foto' : item.imagen ? 'Cambiar la imagen' : 'Poner una imagen', () => elegir('image/*', false, async ([f]) => {
      const { imagen, ancho, alto } = await prepararImagen(f);
      cambiar(esFoto ? { imagen, ancho, alto } : { imagen });
    })),
    item.archivo && boton('Quitar el vídeo', () => { delete item.inicio; delete item.fin; cambiar({ archivo: '', duracion: '' }); })));
  if (avisos.has(item)) partes.push(el('p', { class: 'fallo' }, avisos.get(item)));
  if (!esFoto) {
    partes.push(campo(`${clave}.enlace`, 'Enlace de Instagram o de YouTube', item.enlace, (v, entrada) => {
      const limpio = v && limpiarEnlace(v);
      if (limpio === null) entrada.setAttribute('aria-invalid', 'true');
      else item.enlace = limpio;
    }, { inputmode: 'url', ayuda: item.archivo && 'Se ve el vídeo que has subido. El enlace sale debajo, como «Ver en Instagram».' }));
  }
  return el('div', { class: 'medio' }, ...partes);
}

// Formulario para añadir vídeos o fotos a una lista.
function alta(nombre) {
  const subir = {
    videos: ['Subir un vídeo', 'video/*'],
    fotos: ['Añadir fotos', 'image/*'],
    infancia: ['Subir una foto o un vídeo', 'image/*,video/*'],
  }[nombre];
  const archivo = boton(subir[0], () => elegir(subir[1], true, (archivos) => recibir(archivos, nombre)));
  if (nombre === 'fotos') return el('div', { class: 'alta' }, archivo);
  const entrada = el('input', { id: `alta-${nombre}`, inputmode: 'url', autocomplete: 'off', oninput: () => entrada.removeAttribute('aria-invalid') });
  return el('form', { class: 'alta', onsubmit: (e) => {
    e.preventDefault();
    const enlace = limpiarEnlace(entrada.value.trim());
    if (!enlace) {
      entrada.setAttribute('aria-invalid', 'true');
      entrada.focus();
      return estado(falloDeEnlace(entrada.value), { mal: true });
    }
    entrada.value = '';
    trabajar(async () => anadir(nombre, [{ ...plantillas[nombre](), enlace, imagen: await imagenDeYoutube(enlace) }]));
  } },
  el('div', { class: 'enlazar' }, el('div', { class: 'campo' }, el('label', { for: entrada.id }, 'Enlace de Instagram o de YouTube'), entrada), el('button', { type: 'submit' }, 'Añadir')),
  archivo);
}
const hoja = () => ({ es: '', en: '', fr: '' });
const plantillas = {
  videos: () => ({ titulo: hoja(), texto: hoja(), lugar: hoja(), ano: '', programa: '', duracion: '', imagen: '', enlace: '', archivo: '' }),
  fotos: () => ({ imagen: '', ancho: 0, alto: 0, pie: hoja(), credito: '' }),
  infancia: () => ({ titulo: hoja(), ano: '', imagen: '', enlace: '', archivo: '' }),
};
function anadir(nombre, items) {
  datos[nombre].unshift(...items);
  items.forEach((i) => desplegadas.add(i));
  tocar();
  pintar();
  ir(`${nombre}.0`);
}
async function recibir(archivos, destino) {
  const grupos = new Map();
  const fallos = [];
  for (const f of archivos) {
    const esVideo = f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(f.name);
    const lista = destino === 'infancia' ? destino : esVideo ? 'videos' : 'fotos';
    try {
      const listo = esVideo ? await prepararVideo(f) : await prepararImagen(f);
      if (!esVideo && lista !== 'fotos') { delete listo.ancho; delete listo.alto; }
      const item = { ...plantillas[lista](), ...listo };
      if (avisos.has(listo)) avisos.set(item, avisos.get(listo));
      grupos.set(lista, [...(grupos.get(lista) || []), item]);
    } catch (e) {
      fallos.push(e.message);
    }
  }
  for (const [lista, items] of grupos) {
    abierta = lista === 'infancia' ? 'historia' : lista;
    anadir(lista, items);
  }
  if (fallos.length) throw new Error(fallos.join(' '));
}

// ——— Listas: tarjetas que se abren, se ordenan y se quitan
function lista(clave, elementos, { nombre, cuerpo, nuevo, rotuloNuevo, delante }) {
  const conImagen = elementos === datos[clave];
  const mover = (i, j) => {
    elementos.splice(j, 0, ...elementos.splice(i, 1));
    tocar();
    pintar();
    const flechas = [...document.querySelector(`[data-campo="${clave}.${j}"]`).closest('li').querySelectorAll('.flechas button')];
    (flechas[j > i ? 1 : 0].disabled ? flechas[j > i ? 0 : 1] : flechas[j > i ? 1 : 0]).focus();
  };
  const quitar = (i) => {
    const [item] = elementos.splice(i, 1);
    tocar();
    pintar();
    estado(`Quitado: ${nombre(item) || 'sin título'}`, { remedio: ['Deshacer', () => { elementos.splice(i, 0, item); tocar(); pintar(); ir(`${clave}.${i}`); }] });
  };
  return el('div', { class: 'cuerpo', style: 'padding:0' },
    elementos.length > 0 && el('ol', { class: 'lista' }, ...elementos.map((item, i) => {
      const titulo = () => nombre(item) || 'Sin título';
      const rotulo = el('span', {}, titulo());
      const tarjeta = el('details', {
        'data-campo': `${clave}.${i}`, open: desplegadas.has(item),
        ontoggle: () => desplegadas[tarjeta.open ? 'add' : 'delete'](item),
        oninput: () => { rotulo.textContent = titulo(); },
      },
      el('summary', {}, conImagen && (item.imagen ? el('img', { src: vista(item.imagen), alt: '' }) : el('span', { class: 'sin-imagen' })), rotulo),
      el('div', { class: 'cuerpo' }, ...cuerpo(item, `${clave}.${i}`), boton('Quitar', () => quitar(i), { class: 'quitar' })));
      const flecha = (signo, verbo, j) => boton(signo, () => mover(i, j), { 'aria-label': `${verbo}: ${titulo()}`, disabled: j < 0 || j >= elementos.length });
      return el('li', {}, tarjeta, el('div', { class: 'flechas' }, flecha('↑', 'Subir', i - 1), flecha('↓', 'Bajar', i + 1)));
    })),
    nuevo && boton(rotuloNuevo, () => {
      const item = nuevo();
      elementos.splice(delante ? 0 : elementos.length, 0, item);
      desplegadas.add(item);
      tocar();
      pintar();
      ir(`${clave}.${delante ? 0 : elementos.length - 1}`);
    }, { class: 'quitar' }));
}
// El nombre de una tarjeta, en el idioma elegido.
const tr = (t) => (t && typeof t === 'object' ? t[idioma] || t.es : t) || '';

// ——— Foto de portada, con el punto que debe quedar a la vista
function portada() {
  datos.encuadre ||= [50, 25];
  const img = el('img', { src: vista(datos.portada), alt: '' });
  const punto = el('span', { class: 'punto' });
  const colocar = () => { [punto.style.left, punto.style.top] = datos.encuadre.map((n) => `${n}%`); };
  const fijar = (...xy) => {
    datos.encuadre = xy.map((n) => Math.round(Math.min(100, Math.max(0, n))));
    colocar();
    tocar();
  };
  colocar();
  return el('div', { class: 'medio', 'data-campo': 'portada.foto' },
    el('button', {
      type: 'button', class: 'encuadre', 'aria-label': 'Foto de portada. Haz clic en la cara o mueve el punto con las flechas.',
      onclick: (e) => {
        if (!e.detail) return; // pulsado con el teclado
        const r = img.getBoundingClientRect();
        fijar(((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100);
      },
      onkeydown: (e) => {
        const paso = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[e.key];
        if (!paso) return;
        e.preventDefault();
        fijar(datos.encuadre[0] + paso[0], datos.encuadre[1] + paso[1]);
      },
    }, img, punto),
    el('p', { class: 'nota' }, 'Haz clic en la cara para que el nombre no la tape.'),
    boton('Cambiar la foto', () => elegir('image/*', false, async ([f]) => {
      datos.portada = (await prepararImagen(f, 2400)).imagen;
      datos.encuadre = [50, 25];
      for (const c of Object.keys(IDIOMAS)) textos.portada.alt[c] = 'Alejandro Rodríguez';
      tocar();
      pintar();
    })));
}

// ——— Secciones del panel, en el orden de la web
const SECCIONES = {
  portada: ['Portada', () => [
    portada(),
    texto('portada.alt', 'Qué se ve en la foto', { largo: true, ayuda: 'No sale en la web. Lo leen Google y quien no puede ver la imagen.' }),
    texto('portada.oficio', 'Profesión'),
    texto('portada.linea', 'Presentación', { largo: true }),
    texto('portada.ver', 'Botón rojo', { ayuda: 'Lleva a «Mi historia» y abre el vídeo.' }),
    texto('portada.contacto', 'Botón blanco'),
    texto('portada.faldon', 'Faja amarilla: comienzo'),
    campo('portada.cadenas', 'Faja amarilla: programas y cadenas', textos.portada.cadenas.join(', '), (v) => {
      textos.portada.cadenas = v.split(',').map((s) => s.trim()).filter(Boolean);
    }, { largo: true, ayuda: 'Separados por comas.' }),
  ]],
  historia: ['Mi historia', () => [
    mostrar('historia'),
    texto('historia.titulo', 'Título', { largo: true }),
    el('div', { class: 'cuerpo', style: 'padding:0', 'data-campo': 'historia.video' },
      el('h3', {}, 'Vídeo principal'), medio(datos.historia, 'historia.video'),
      traducible(datos.historia, 'titulo', 'historia.video.titulo', 'Título del vídeo', { ayuda: 'No se ve en la web. Lo lee quien navega con lector de pantalla.' })),
    texto('historia.intro', 'Comienzo', { largo: true }),
    el('h3', {}, 'Momentos del vídeo'),
    lista('historia.momentos', textos.historia.momentos, {
      nombre: (m) => [m.minuto, tr(m.cita)].filter(Boolean).join(' '),
      cuerpo: (m, clave) => [dato(m, 'minuto', `${clave}.minuto`, 'Minuto', { placeholder: '0:16' }), traducible(m, 'cita', `${clave}.cita`, 'Lo que digo', { largo: true }), traducible(m, 'texto', `${clave}.texto`, 'Comentario', { largo: true })],
      nuevo: () => ({ minuto: '', cita: hoja(), texto: hoja() }), rotuloNuevo: 'Añadir un momento',
    }),
    texto('historia.final', 'Final', { largo: true }),
    el('h3', {}, 'Otras imágenes'),
    alta('infancia'),
    lista('infancia', datos.infancia, {
      nombre: (v) => [v.ano, tr(v.titulo)].filter(Boolean).join(' '),
      cuerpo: (v, clave) => [medio(v, clave), traducible(v, 'titulo', `${clave}.titulo`, 'Título'), dato(v, 'ano', `${clave}.ano`, 'Año', { inputmode: 'numeric' })],
    }),
  ]],
  videos: ['Vídeos', () => [
    mostrar('videos'),
    alta('videos'),
    el('p', { class: 'nota' }, 'El primero de la lista es el que se ve en grande.'),
    lista('videos', datos.videos, {
      nombre: (v) => tr(v.titulo),
      cuerpo: (v, clave) => [
        medio(v, clave),
        traducible(v, 'titulo', `${clave}.titulo`, 'Título'),
        traducible(v, 'texto', `${clave}.texto`, 'Qué se ve', { largo: true }),
        traducible(v, 'lugar', `${clave}.lugar`, 'Lugar'),
        dato(v, 'programa', `${clave}.programa`, 'Programa'),
        el('div', { class: 'cortos' }, dato(v, 'ano', `${clave}.ano`, 'Año', { inputmode: 'numeric' }), !v.archivo && dato(v, 'duracion', `${clave}.duracion`, 'Duración', { placeholder: '2:45' })),
      ],
    }),
    texto('videos.titulo', 'Título de la sección'),
    texto('videos.intro', 'Presentación', { largo: true }),
  ]],
  fotos: ['Fotos', () => [
    mostrar('fotos'),
    alta('fotos'),
    el('p', { class: 'nota' }, 'La web las coloca en filas, sin recortarlas, en este orden.'),
    lista('fotos', datos.fotos, {
      nombre: (f) => tr(f.pie) || 'Foto sin pie',
      cuerpo: (f, clave) => [medio(f, clave), traducible(f, 'pie', `${clave}.pie`, 'Pie de foto'), dato(f, 'credito', `${clave}.credito`, 'Autor de la foto')],
    }),
  ]],
  servicios: ['Servicios', () => [
    mostrar('servicios'),
    texto('servicios.titulo', 'Título', { largo: true }),
    ...['francia', 'espana'].flatMap((p) => [
      el('h3', {}, p === 'francia' ? 'Desde Francia' : 'Sobre España'),
      texto(`servicios.${p}.pais`, 'País'), texto(`servicios.${p}.para`, 'Para quién'), texto(`servicios.${p}.texto`, 'Qué ofreces', { largo: true }),
    ]),
    el('h3', {}, 'Otros servicios'),
    lista('servicios.otros', textos.servicios.otros, {
      nombre: (o) => tr(o.nombre),
      cuerpo: (o, clave) => [traducible(o, 'nombre', `${clave}.nombre`, 'Servicio'), traducible(o, 'texto', `${clave}.texto`, 'Descripción', { largo: true })],
      nuevo: () => ({ nombre: hoja(), texto: hoja() }), rotuloNuevo: 'Añadir un servicio',
    }),
  ]],
  carrera: ['Trayectoria', () => [
    mostrar('carrera'),
    texto('carrera.titulo', 'Título'),
    texto('carrera.intro', 'Presentación', { largo: true }),
    el('h3', {}, 'Puestos'),
    lista('carrera.puestos', textos.carrera.puestos, {
      nombre: (p) => [p.desde, p.programa].filter(Boolean).join(' '),
      cuerpo: (p, clave) => [
        dato(p, 'programa', `${clave}.programa`, 'Programa'), dato(p, 'cadena', `${clave}.cadena`, 'Cadena'), traducible(p, 'trabajo', `${clave}.trabajo`, 'Trabajo'),
        el('div', { class: 'cortos' }, dato(p, 'desde', `${clave}.desde`, 'Desde', { inputmode: 'numeric' }), dato(p, 'hasta', `${clave}.hasta`, 'Hasta', { inputmode: 'numeric', placeholder: 'Hoy' })),
      ],
      nuevo: () => ({ desde: String(new Date().getFullYear()), hasta: '', programa: '', cadena: '', trabajo: hoja() }), rotuloNuevo: 'Añadir un puesto', delante: true,
    }),
    texto('carrera.nota', 'Nota', { largo: true, ayuda: 'Para explicar las cadenas a quien no es de España.' }),
    el('h3', {}, 'Idiomas'),
    lista('carrera.idiomas', textos.carrera.idiomas, {
      nombre: (o) => tr(o.nombre),
      cuerpo: (o, clave) => [traducible(o, 'nombre', `${clave}.nombre`, 'Idioma'), traducible(o, 'nivel', `${clave}.nivel`, 'Nivel')],
      nuevo: () => ({ nombre: hoja(), nivel: hoja() }), rotuloNuevo: 'Añadir un idioma',
    }),
    el('h3', {}, 'Formación'),
    lista('carrera.formacion', textos.carrera.formacion, {
      nombre: (o) => tr(o.nombre),
      cuerpo: (o, clave) => [traducible(o, 'nombre', `${clave}.nombre`, 'Estudios'), traducible(o, 'detalle', `${clave}.detalle`, 'Centro y año')],
      nuevo: () => ({ nombre: hoja(), detalle: hoja() }), rotuloNuevo: 'Añadir una formación', delante: true,
    }),
  ]],
  clases: ['Clases', () => [
    mostrar('clases'),
    texto('clases.titulo', 'Título'), texto('clases.texto', 'Presentación', { largo: true }), texto('clases.detalle', 'Qué ofreces', { largo: true }), texto('clases.boton', 'Botón'),
    texto('clases.asunto', 'Asunto del correo que se abre'),
    el('h3', {}, 'Palabras'),
    texto('clases.palabrasTitulo', 'Título de las palabras'),
    lista('clases.palabras', textos.clases.palabras, {
      nombre: (p) => p.es,
      cuerpo: (p, clave) => [dato(p, 'es', `${clave}.es`, 'En español'), dato(p, 'en', `${clave}.en`, 'En inglés'), dato(p, 'fr', `${clave}.fr`, 'En francés')],
      nuevo: hoja, rotuloNuevo: 'Añadir una palabra',
    }),
  ]],
  contacto: ['Contacto', () => [
    texto('contacto.titulo', 'Título'), texto('contacto.texto', 'Texto', { largo: true }),
    texto('contacto.correo', 'Enlace del correo'),
    campo('contacto.direccion', 'Correo electrónico', datos.correo, (v, entrada) => {
      if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) entrada.setAttribute('aria-invalid', 'true');
      datos.correo = v;
    }, { inputmode: 'email', autocapitalize: 'off' }),
    texto('contacto.asunto', 'Asunto del correo que se abre'),
    ...['linkedin', 'instagram'].map((red) => campo(`contacto.${red}`, red === 'linkedin' ? 'LinkedIn' : 'Instagram', datos[red], (v, entrada) => {
      if (v && !/^https:\/\/\S+$/.test(v)) entrada.setAttribute('aria-invalid', 'true');
      datos[red] = v;
    }, { inputmode: 'url', autocapitalize: 'off', placeholder: 'https://' })),
    texto('pie', 'Pie de página', { largo: true }),
    dato(datos, 'legal', 'contacto.legal', 'Texto legal', { ayuda: 'SIRET, nombre de la empresa…' }),
  ]],
  buscadores: ['Google', () => [
    el('p', { class: 'nota' }, 'Lo que sale en Google y al compartir el enlace. La imagen es la foto de portada.'),
    texto('buscadores.titulo', 'Título'), texto('buscadores.descripcion', 'Descripción', { largo: true }),
  ]],
};
const ANCLAS = { historia: '#historia', videos: '#videos', fotos: '#fotos', servicios: '#servicios', carrera: '#trayectoria', clases: '#clases', contacto: '#contacto' };

function pintar() {
  const alto = $('panel').scrollTop;
  $('panel').replaceChildren(
    el('div', { class: 'guia' }, el('h1', {}, 'Admin de la web'), el('p', {}, repo
      ? 'Cambia lo que quieras, mira cómo queda y pulsa «Publicar».'
      : 'Estás probando sin clave: cambia lo que quieras y mira cómo queda. No se publica nada.')),
    ...Object.entries(SECCIONES).map(([id, [nombre, campos]]) => {
      const s = el('details', { class: 'seccion', id: `seccion-${id}`, name: 'seccion', open: id === abierta, ontoggle: () => {
        if (s.open) abierta = id;
        else if (abierta === id) abierta = '';
      } },
      el('summary', { onclick: () => !s.open && enVista(ANCLAS[id] || 'body')?.scrollIntoView() },
        el('h2', {}, nombre, textos.ocultas.includes(id) && el('small', {}, ' oculta'))),
      el('div', { class: 'cuerpo' }, ...campos()));
      return s;
    }));
  $('panel').scrollTop = alto;
}

// Abre en el panel lo que corresponde a una clave («videos.2», «portada.linea»…).
function ir(clave) {
  const destino = document.querySelector(`[data-campo="${clave}"]`);
  if (!destino) return;
  $('admin').classList.remove('viendo');
  rotularAlternar();
  for (let d = destino.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  const foco = destino.querySelector('input:not([type=checkbox]), textarea, button');
  (foco?.closest('.campo') || destino).scrollIntoView({ block: destino.offsetHeight > $('panel').clientHeight ? 'start' : 'center' });
  if (destino.tagName === 'DETAILS') destino.scrollIntoView({ block: 'start' });
  (destino.tagName === 'DETAILS' ? destino.querySelector('summary') : foco)?.focus({ preventScroll: true });
}

function cambiarIdioma(codigo, clave) {
  idioma = codigo;
  for (const b of document.querySelectorAll('[data-idioma]')) b.setAttribute('aria-pressed', b.dataset.idioma === codigo);
  pintar();
  refrescar(true);
  if (clave) ir(clave);
}

// ——— Vista previa: la página de verdad, rehecha con los cambios. La nueva se carga detrás y sustituye a la anterior sin parpadeo
const marcos = [...document.querySelectorAll('#marco iframe')];
const TARJETAS = { videos: '#escaleta li', fotos: '#fotos figure', infancia: '#infancia figure' };
const enVista = (selector) => marcos[0].contentDocument?.querySelector(selector);
let espera;

function refrescar(yaMismo) {
  clearTimeout(espera);
  espera = setTimeout(() => {
    guardarBorrador();
    const conVistas = (o) => (Array.isArray(o) ? o.map(conVistas) : o && typeof o === 'object'
      ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v && ['imagen', 'archivo'].includes(k) ? vista(v) : conVistas(v)])) : o);
    marcos[1].srcdoc = pagina(idioma, textos, datos, { vista: { base: new URL(`${IDIOMAS[idioma].carpeta}/`.replace(/^\/$/, ''), RAIZ).href, ruta: vista, datos: conVistas(datos) } });
  }, yaMismo ? 0 : 350);
}
function alCargar({ target: marco }) {
  if (marco !== marcos[1] || !marco.srcdoc) return;
  const doc = marco.contentDocument;
  doc.head.append(Object.assign(doc.createElement('style'), { textContent: `
    html { scroll-behavior: auto !important; } *, *::before, *::after { animation: none !important; transition: none !important; }
    :is([data-t], ${Object.values(TARJETAS).join(', ')}, .monitor):hover { outline: 3px solid #1b2fc4; outline-offset: -3px; cursor: pointer; }
    .editando { outline: 3px solid #1b2fc4 !important; outline-offset: -3px; }` }));
  doc.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const n = e.target;
    const cambio = n.closest('.idiomas a')?.lang;
    if (cambio) return cambiarIdioma(cambio);
    const ancla = n.closest('.menu a')?.getAttribute('href');
    if (ancla) {
      abierta = Object.keys(ANCLAS).find((id) => ANCLAS[id] === ancla);
      pintar();
      return enVista(ancla)?.scrollIntoView();
    }
    const [tipo, selector] = Object.entries(TARJETAS).find(([, s]) => n.closest(s)) || [];
    if (tipo) return ir(`${tipo}.${[...doc.querySelectorAll(selector)].indexOf(n.closest(selector))}`);
    ir(n.closest('.monitor') ? 'videos.0' : n.closest('[data-t]')?.dataset.t);
  }, true);
  recibirArrastre(doc);
  marco.contentWindow.scrollTo(0, marcos[0].contentWindow?.scrollY || 0);
  marcos.reverse();
  marcos[0].classList.add('visible');
  marcos[1].classList.remove('visible');
  senalar(document.activeElement);
}
for (const m of marcos) m.addEventListener('load', alCargar);

// Señala en la vista previa lo que se está cambiando.
function senalar(nodo) {
  const clave = nodo?.closest?.('#panel [data-campo]')?.dataset.campo;
  for (const n of marcos[0].contentDocument?.querySelectorAll('.editando') || []) n.classList.remove('editando');
  if (!clave) return;
  const [tipo, i] = clave.split('.');
  const destino = TARJETAS[tipo] && Number(i) >= 0 ? marcos[0].contentDocument.querySelectorAll(TARJETAS[tipo])[i]
    : enVista(`[data-t="${clave}"]`) || enVista(`[data-t="${clave.split('.').slice(0, -1).join('.')}"]`);
  if (!destino) return;
  destino.classList.add('editando');
  const { top, bottom } = destino.getBoundingClientRect();
  if (top < 0 || bottom > marcos[0].contentWindow.innerHeight) destino.scrollIntoView({ block: 'center' });
}
$('panel').addEventListener('focusin', (e) => senalar(e.target));

let anchoElegido = 1280;
function ajustar() {
  const { clientWidth: w, clientHeight: h } = $('marco');
  const ancho = innerWidth <= 900 ? w : anchoElegido === 1280 ? Math.max(1280, w) : anchoElegido;
  const escala = Math.min(1, w / ancho);
  for (const m of marcos) Object.assign(m.style, { width: `${ancho}px`, height: `${h / escala}px`, transform: `translateX(${(w - ancho * escala) / 2}px) scale(${escala})` });
}
new ResizeObserver(ajustar).observe($('marco'));
for (const b of document.querySelectorAll('[data-ancho]')) {
  b.addEventListener('click', () => {
    anchoElegido = Number(b.dataset.ancho);
    for (const o of document.querySelectorAll('[data-ancho]')) o.setAttribute('aria-pressed', o === b);
    ajustar();
  });
}
function rotularAlternar() {
  $('alternar').textContent = $('admin').classList.contains('viendo') ? 'Volver a cambiar' : 'Ver cómo queda';
}
$('alternar').addEventListener('click', () => { $('admin').classList.toggle('viendo'); rotularAlternar(); });

// Los archivos también se pueden arrastrar a la página.
function recibirArrastre(objetivo) {
  objetivo.addEventListener('dragover', (e) => e.preventDefault());
  objetivo.addEventListener('drop', (e) => {
    e.preventDefault();
    const archivos = [...e.dataTransfer.files];
    if (datos && archivos.length && !ocupado) trabajar(() => recibir(archivos));
  });
}
recibirArrastre(window);

// ——— Publicar
const vacio = (v) => (v && typeof v === 'object' ? Object.values(v).every(vacio) : !v);

function revisar() {
  const malo = $('panel').querySelector('[data-campo] [aria-invalid=true]')?.closest('[data-campo]').dataset.campo;
  if (malo) return [malo, /enlace$/.test(malo) ? 'Ese enlace no sirve: copia la dirección de un reel, de una publicación o de un vídeo de YouTube.' : 'Revisa el campo marcado en rojo.'];
  for (const nombre of ['videos', 'infancia']) {
    for (const [i, v] of datos[nombre].entries()) {
      if (!v.titulo?.es) return [`${nombre}.${i}.titulo`, 'Falta el título en español.', 'es'];
      if (nombre === 'videos' && !v.enlace && !v.archivo) return [`videos.${i}.enlace`, 'Falta el vídeo: pega un enlace o sube un archivo.'];
      if (nombre === 'infancia' && !v.imagen && !v.enlace && !v.archivo) return [`infancia.${i}.enlace`, 'Falta la imagen o el vídeo.'];
    }
  }
}
async function publicar() {
  const [clave, aviso, codigo] = revisar() || [];
  if (clave) {
    if (codigo && codigo !== idioma) cambiarIdioma(codigo);
    ir(clave);
    return estado(aviso, { mal: true });
  }
  if (!repo) return pedirClave('Para publicar, escribe la clave. Tus cambios siguen aquí.');

  for (const l of [textos.historia.momentos, textos.servicios.otros, textos.carrera.puestos, textos.carrera.idiomas, textos.carrera.formacion, textos.clases.palabras]) {
    l.splice(0, l.length, ...l.filter((o) => !vacio(o)));
  }
  pintar();
  const enviado = serie();
  const contenido = escribirContenido(datos);
  const html = paginas(textos, datos, Date.now().toString(36));
  const usado = (ruta) => contenido.includes(JSON.stringify(ruta));
  ocupado = true;
  $('publicar').disabled = true;
  estado('Publicando…');
  try {
    await repo.publicar(new Map([
      ['contenido.js', contenido],
      ['admin/textos.json', `${JSON.stringify(textos, null, 2)}\n`],
      ...Object.entries(html),
      ...[...nuevos].filter(([ruta]) => usado(ruta)),
    ]), (ruta) => /^(fotos|videos)\//.test(ruta) && !usado(ruta), (n, total) => estado(`Subiendo archivos: ${n} de ${total}…`));
  } catch (e) {
    ocupado = false;
    $('publicar').disabled = false;
    if (e.acceso) return pedirClave(`${e.message} Tus cambios siguen aquí.`);
    return estado(e.message, { mal: true });
  }
  ocupado = false;
  publicado = enviado;
  nuevos.clear();
  await almacen.hacer('clear');
  tocar();
  esperarEnLaWeb(html['index.html']);
}
// GitHub tarda alrededor de un minuto en poner los cambios en la web.
let vez = 0;
async function esperarEnLaWeb(html) {
  const esta = ++vez;
  const avisar = (...args) => esta === vez && !ocupado && serie() === publicado && estado(...args);
  avisar('Publicado. En un minuto estará en la web.');
  for (let i = 0; i < 60 && esta === vez; i++) {
    await pausa(4000);
    const visto = await fetch(`${textos.dominio}/index.html?x=${Date.now()}`, { cache: 'no-store' }).then((r) => r.text()).catch(() => '');
    if (visto === html) return avisar('Ya está en la web.');
  }
  avisar('Publicado. La web está tardando más de lo normal: mírala dentro de unos minutos.');
}

// ——— Entrar y salir
function pedirClave(mensaje) {
  $('admin').hidden = true;
  $('acceso').hidden = false;
  $('fallo').textContent = mensaje || '';
  $('fallo').hidden = !mensaje;
  $('probar').textContent = datos ? 'Volver sin clave' : 'Probar sin clave';
  $('entrar').disabled = $('probar').disabled = false;
  $('clave').focus();
}
async function abrir(contenidoJs, textosJson) {
  const leido = JSON.stringify([leerContenido(contenidoJs), JSON.parse(textosJson)]);
  const seguir = datos && leido === publicado; // venía de probar sin clave: se conservan los cambios
  if (!seguir) {
    publicado = leido;
    [datos, textos] = JSON.parse(leido);
  }
  $('acceso').hidden = true;
  $('admin').hidden = false;
  $('salir').textContent = repo ? 'Salir' : 'Escribir la clave';
  $('ver').href = `${textos.dominio}/?v=${Date.now()}`;
  cambiarIdioma(idioma);
  tocar();
  if (!seguir) await recuperarBorrador();
}
async function entrar(clave) {
  $('fallo').hidden = true;
  $('entrar').disabled = $('probar').disabled = true;
  try {
    const conexion = conectar(clave);
    await conexion.comprobar();
    const leido = await conexion.leer();
    repo = conexion;
    localStorage.removeItem(LLAVE);
    ($('recordar').checked ? localStorage : sessionStorage).setItem(LLAVE, clave);
    await abrir(...leido);
  } catch (e) {
    if (e.acceso) { localStorage.removeItem(LLAVE); sessionStorage.removeItem(LLAVE); }
    pedirClave(e.message);
  }
}
async function probar() {
  if (datos) {
    $('acceso').hidden = true;
    $('admin').hidden = false;
    return;
  }
  const leer = (ruta) => fetch(new URL(ruta, location.href), { cache: 'no-store' }).then((r) => (r.ok ? r.text() : Promise.reject(new Error('No se ha podido leer la web. Recarga la página.'))));
  try {
    await abrir(...await Promise.all(['../contenido.js', 'textos.json'].map(leer)));
  } catch (e) {
    pedirClave(e.message);
  }
}
$('acceso').addEventListener('submit', (e) => {
  e.preventDefault();
  const clave = $('clave').value.trim();
  if (clave) entrar(clave);
  else pedirClave('Escribe la clave de acceso.');
});
$('probar').addEventListener('click', probar);
$('publicar').addEventListener('click', publicar);
$('salir').addEventListener('click', () => {
  if (!repo) return pedirClave();
  localStorage.removeItem(LLAVE);
  sessionStorage.removeItem(LLAVE);
  location.reload();
});
$('ver').addEventListener('click', () => { $('ver').href = `${textos.dominio}/?v=${Date.now()}`; });
for (const b of document.querySelectorAll('[data-idioma]')) b.addEventListener('click', () => cambiarIdioma(b.dataset.idioma));

const guardada = localStorage.getItem(LLAVE) || sessionStorage.getItem(LLAVE);
if (guardada) entrar(guardada);
