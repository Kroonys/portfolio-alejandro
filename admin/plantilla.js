// Crea las páginas de la web a partir de los textos (textos.json) y del contenido (contenido.js).
// La usan el admin, al publicar, y fuente/generar.mjs en el ordenador.

export const IDIOMAS = {
  es: { carpeta: '', nombre: 'Español' },
  en: { carpeta: 'en', nombre: 'English' },
  fr: { carpeta: 'fr', nombre: 'Français' },
};

// Textos de la interfaz. No se cambian desde el admin.
const FIJOS = {
  es: {
    saltar: 'Ir al contenido',
    menu: { videos: 'Vídeos', servicios: 'Servicios', trayectoria: 'Trayectoria', clases: 'Clases', contacto: 'Contacto' },
    secciones: 'Secciones',
    idioma: 'Idioma',
    fotos: 'Fotos',
    videos: 'Lista de vídeos',
    instagram: 'Ver en Instagram',
    columnas: ['Años', 'Programa', 'Cadena', 'Trabajo'],
    desde: 'Desde',
    idiomas: 'Idiomas',
    formacion: 'Formación',
    reproductor: {
      ver: 'Ver con sonido',
      cargar: 'Abrir el vídeo',
      aviso: 'Se carga desde Instagram. Pulsa play en su reproductor.',
      error: 'No se ha podido cargar el vídeo.',
      local: 'YouTube no funciona con la web abierta desde el ordenador. Publicada en internet, el vídeo se verá aquí.',
      youtube: 'Ver en YouTube',
    },
  },
  en: {
    saltar: 'Skip to content',
    menu: { videos: 'Videos', servicios: 'Services', trayectoria: 'Experience', clases: 'Lessons', contacto: 'Contact' },
    secciones: 'Sections',
    idioma: 'Language',
    fotos: 'Photos',
    videos: 'Video list',
    instagram: 'Watch on Instagram',
    columnas: ['Years', 'Programme', 'Channel', 'Role'],
    desde: 'Since',
    idiomas: 'Languages',
    formacion: 'Education',
    reproductor: {
      ver: 'Play with sound',
      cargar: 'Open the video',
      aviso: 'Loads from Instagram. Press play in its player.',
      error: 'The video could not be loaded.',
      local: 'YouTube does not play while the site is opened from a computer. Once the site is online, the video will play here.',
      youtube: 'Watch on YouTube',
    },
  },
  fr: {
    saltar: 'Aller au contenu',
    menu: { videos: 'Vidéos', servicios: 'Services', trayectoria: 'Parcours', clases: 'Cours', contacto: 'Contact' },
    secciones: 'Rubriques',
    idioma: 'Langue',
    fotos: 'Photos',
    videos: 'Liste des vidéos',
    instagram: 'Voir sur Instagram',
    columnas: ['Années', 'Émission', 'Chaîne', 'Poste'],
    desde: 'Depuis',
    idiomas: 'Langues',
    formacion: 'Formation',
    reproductor: {
      ver: 'Lire avec le son',
      cargar: 'Ouvrir la vidéo',
      aviso: 'Chargée depuis Instagram. Appuyez sur lecture dans son lecteur.',
      error: 'La vidéo n’a pas pu être chargée.',
      local: 'YouTube ne fonctionne pas quand le site est ouvert depuis l’ordinateur. Une fois le site en ligne, la vidéo se lira ici.',
      youtube: 'Voir sur YouTube',
    },
  },
};

export const leerContenido = (js) => JSON.parse(js.match(/window\.CONTENIDO\s*=\s*([\s\S]*?);?\s*$/)[1]);
export const escribirContenido = (datos) => `// Vídeos, fotos y contacto de la web. Se cambia desde el admin.\nwindow.CONTENIDO = ${JSON.stringify(datos, null, 2)};\n`;

// Las tres páginas, listas para publicar: { 'index.html': '…', 'en/index.html': '…', 'fr/index.html': '…' }.
export function paginas(textos, datos, version) {
  return Object.fromEntries(Object.entries(IDIOMAS).map(([codigo, { carpeta }]) =>
    [`${carpeta ? `${carpeta}/` : ''}index.html`, pagina(codigo, textos, datos, { version })]));
}

// `version` evita que el navegador enseñe archivos antiguos después de publicar.
// `vista` ({ base, datos, ruta }) prepara la página para la vista previa del admin: cada texto lleva su clave en data-t.
export function pagina(codigo, textos, datos, { version = '', vista } = {}) {
  const f = FIJOS[codigo];
  const raiz = IDIOMAS[codigo].carpeta ? '../' : '';
  const v = version && `?v=${version}`;

  // Espacios irrompibles: entre una edad y su unidad y, en francés, ante los signos dobles.
  const limpio = (s) => {
    s = s.replace(/(\d) (años|ans)\b/g, '$1 $2');
    return codigo === 'fr' ? s.replace(/ ([;:!?»])/g, ' $1').replace(/« /g, '« ').replace(/([Àà]) (\d)/g, '$1 $2') : s;
  };
  const x = (s) => limpio(String(s)).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
  // Si falta la traducción, sale el texto en español.
  const tr = (t) => (t && typeof t === 'object' ? t[codigo] || t.es || '' : t || '');
  const de = (clave) => clave.split('.').reduce((o, k) => o?.[k], textos);
  const marca = (clave) => (vista ? ` data-t="${clave}"` : '');
  // Un elemento con uno de los textos. Si el texto está vacío, no sale nada.
  const e = (etiqueta, clave, atributos = '') => {
    const t = de(clave);
    const texto = tr(t);
    const enEspanol = codigo !== 'es' && t && typeof t === 'object' && !t[codigo] ? ' lang="es"' : '';
    return texto && `<${etiqueta}${atributos && ` ${atributos}`}${enEspanol}${marca(clave)}>${x(texto)}</${etiqueta}>`;
  };
  const cada = (clave, pintar, separacion = '\n        ') => (de(clave) || []).map((item, i) => pintar(item, `${clave}.${i}`)).join(separacion);

  const ve = (seccion) => !textos.ocultas?.includes(seccion) && (seccion !== 'videos' || datos.videos?.length > 0);
  const menu = Object.entries(f.menu).filter(([id]) => ve(id === 'trayectoria' ? 'carrera' : id));
  const alEmpezar = ['historia', 'videos'].find(ve) || 'contacto';
  const url = (c) => `${textos.dominio}/${IDIOMAS[c].carpeta ? `${IDIOMAS[c].carpeta}/` : ''}`;
  const anos = ({ desde, hasta }) => (!hasta ? `${f.desde} ${desde}` : hasta === desde ? desde : `${desde}–${hasta}`);

  return `<!doctype html>
<html lang="${codigo}" data-raiz="${raiz}">
<head>
<meta charset="utf-8">${vista ? `\n<base href="${vista.base}">` : ''}
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${x(tr(textos.buscadores.titulo))}</title>
<meta name="description" content="${x(tr(textos.buscadores.descripcion))}">
<meta name="theme-color" content="#140a0c">${textos.borrador ? '\n<meta name="robots" content="noindex">' : ''}
<meta property="og:type" content="profile">
<meta property="og:title" content="${x(tr(textos.buscadores.titulo))}">
<meta property="og:description" content="${x(tr(textos.buscadores.descripcion))}">
<meta property="og:url" content="${url(codigo)}">
<meta property="og:image" content="${textos.dominio}/${datos.portada}">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${url(codigo)}">
${Object.keys(IDIOMAS).map((c) => `<link rel="alternate" hreflang="${c}" href="${url(c)}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${url('es')}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' fill='%23cf102d'/%3E%3Cpath d='M16 6l7 20h-4.4l-1.300-4.200h-4.600L11.400 26H7z' fill='%23fff'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.bunny.net">
<link rel="stylesheet" href="https://fonts.bunny.net/css?family=sofia-sans:400,700|sofia-sans-condensed:600,700|sofia-sans-extra-condensed:800&amp;display=swap">
<link rel="stylesheet" href="${raiz}estilo.css${v}">
</head>
<body>
<a class="saltar" href="#contenido">${x(f.saltar)}</a>

<header class="portada"${marca('portada.foto')}>
  <img id="portada" src="${x(vista ? vista.ruta(datos.portada) : raiz + datos.portada)}" alt="${x(tr(textos.portada.alt))}" fetchpriority="high">
  <div class="barra">
    <nav class="menu" aria-label="${x(f.secciones)}">
      ${menu.map(([id, n]) => `<a href="#${id}">${x(n)}</a>`).join('\n      ')}
    </nav>
    <nav class="idiomas" aria-label="${x(f.idioma)}">
      ${Object.entries(IDIOMAS).map(([c, { carpeta, nombre }]) => `<a href="${raiz}${carpeta ? `${carpeta}/` : ''}index.html" lang="${c}" hreflang="${c}" aria-label="${nombre}"${c === codigo ? ' aria-current="page"' : ''}>${c.toUpperCase()}</a>`).join('\n      ')}
    </nav>
  </div>
  <div class="rotulo">
    ${e('p', 'portada.oficio', 'class="oficio"')}
    <h1><span>Alejandro</span> <span>Rodríguez</span></h1>
    <div class="linea">
      ${e('p', 'portada.linea')}
      <p class="acciones">${e('a', 'portada.ver', `class="boton" id="empezar" href="#${alEmpezar}"`)} ${e('a', 'portada.contacto', 'class="boton claro" href="#contacto"')}</p>
    </div>
  </div>
  <p class="faldon"${marca('portada.cadenas')}>${e('strong', 'portada.faldon')} ${(textos.portada.cadenas || []).map((p) => `<span lang="es">${x(p)}</span>`).join(' ')}</p>
</header>

<main id="contenido" tabindex="-1">${ve('historia') ? `
  <section class="historia" id="historia">
    ${e('h2', 'historia.titulo')}
    <div class="cinta">
      <div class="imagenes">
        <div class="pantalla" id="primer"${marca('historia.video')}></div>
        <div class="otras" id="infancia"></div>
      </div>
      <div class="relato">
        ${e('p', 'historia.intro', 'class="entrada"')}
        <ol class="momentos">
          ${cada('historia.momentos', (m, clave) => `<li${marca(clave)}><b>${x(m.minuto || '')}</b> <div>${e('p', `${clave}.cita`, 'class="cita"')}${e('p', `${clave}.texto`)}</div></li>`, '\n          ')}
        </ol>
        ${e('p', 'historia.final', 'class="final"')}
      </div>
    </div>
  </section>
` : ''}${ve('videos') ? `
  <section class="videos" id="videos">
    <div class="cabeza">
      ${e('h2', 'videos.titulo')}
      ${e('p', 'videos.intro')}
    </div>
    <div class="control">
      <div class="monitor">
        <div class="pantalla" id="pantalla"></div>
        <div class="ficha" aria-live="polite">
          <h3 id="ficha-titulo"></h3>
          <p class="datos" id="ficha-datos"></p>
          <p id="ficha-texto"></p>
          <p><a id="ficha-enlace" href="${x(datos.instagram || '')}" target="_blank" rel="noopener">${x(f.instagram)}</a></p>
        </div>
      </div>
      <ol class="escaleta" id="escaleta" aria-label="${x(f.videos)}"></ol>
    </div>
    <noscript><p><a href="${x(datos.instagram || '')}">${x(f.instagram)}</a></p></noscript>
  </section>
` : ''}${ve('fotos') ? `
  <section class="fotos" id="fotos" aria-label="${x(f.fotos)}" tabindex="0"></section>
` : ''}${ve('servicios') ? `
  <section class="servicios" id="servicios">
    ${e('h2', 'servicios.titulo')}
    <div class="duplex">${['francia', 'espana'].map((pais) => `
      <article class="${pais}">
        ${e('p', `servicios.${pais}.pais`, 'class="pais"')}
        ${e('h3', `servicios.${pais}.para`)}
        ${e('p', `servicios.${pais}.texto`)}
      </article>`).join('')}
    </div>
    <div class="otros">
      ${cada('servicios.otros', (o, clave) => `<article${marca(clave)}>${e('h3', `${clave}.nombre`)}${e('p', `${clave}.texto`)}</article>`, '\n      ')}
    </div>
  </section>
` : ''}${ve('carrera') ? `
  <section class="carrera" id="trayectoria">
    ${e('h2', 'carrera.titulo')}
    ${e('p', 'carrera.intro', 'class="bio"')}
    <table>
      <thead><tr>${f.columnas.map((c) => `<th scope="col">${x(c)}</th>`).join('')}</tr></thead>
      <tbody>
        ${cada('carrera.puestos', (p, clave) => `<tr${marca(clave)}><td>${x(anos(p))}</td><th scope="row" lang="es">${x(p.programa || '')}</th><td lang="es">${x(p.cadena || '')}</td><td>${x(tr(p.trabajo))}</td></tr>`)}
      </tbody>
    </table>
    <aside>
      <h3>${x(f.idiomas)}</h3>
      <ul>
        ${cada('carrera.idiomas', (o, clave) => `<li${marca(clave)}><strong>${x(tr(o.nombre))}</strong> ${x(tr(o.nivel))}</li>`)}
      </ul>
      <h3>${x(f.formacion)}</h3>
      <ul>
        ${cada('carrera.formacion', (o, clave) => `<li${marca(clave)}><strong>${x(tr(o.nombre))}</strong> ${x(tr(o.detalle))}</li>`)}
      </ul>
      ${e('p', 'carrera.nota', 'class="nota"')}
    </aside>
  </section>
` : ''}${ve('clases') ? `
  <section class="clases" id="clases">
    <div>
      ${e('h2', 'clases.titulo')}
      ${e('p', 'clases.texto')}
      ${e('p', 'clases.detalle')}
      <p>${e('a', 'clases.boton', `class="boton" href="#contacto" data-asunto="${x(tr(textos.clases.asunto))}"`)}</p>
    </div>
    <div class="palabras">
      ${e('h3', 'clases.palabrasTitulo')}
      <dl>
        ${cada('clases.palabras', (p, clave) => `<div${marca(clave)}><dt lang="es">${x(p.es)}</dt><dd>${x(codigo === 'es' ? [p.fr, p.en].filter(Boolean).join(' / ') : p[codigo] || '')}</dd></div>`)}
      </dl>
    </div>
  </section>
` : ''}</main>

<footer class="contacto" id="contacto">
  ${e('h2', 'contacto.titulo')}
  ${e('p', 'contacto.texto', 'class="para"')}
  <ul>
    <li hidden${marca('contacto.direccion')}><a href="#contacto" data-asunto="${x(tr(textos.contacto.asunto))}">${x(tr(textos.contacto.correo))} <small id="direccion"></small></a></li>${datos.linkedin ? `
    <li${marca('contacto.linkedin')}><a href="${x(datos.linkedin)}" target="_blank" rel="noopener me">LinkedIn</a></li>` : ''}${datos.instagram ? `
    <li${marca('contacto.instagram')}><a href="${x(datos.instagram)}" target="_blank" rel="noopener me">Instagram</a></li>` : ''}
  </ul>
  <p class="cierre">${e('span', 'pie')}${datos.legal ? ` <span${marca('contacto.legal')}>${x(datos.legal)}</span>` : ''}</p>
</footer>

<script>window.TEXTOS=${json(Object.fromEntries(Object.entries(f.reproductor).map(([k, t]) => [k, limpio(t)])))}</script>
${vista ? `<script>window.CONTENIDO=${json(vista.datos)}</script>` : `<script src="${raiz}contenido.js${v}"></script>`}
<script src="${raiz}app.js${v}"></script>
</body>
</html>
`;
}
