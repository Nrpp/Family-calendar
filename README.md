# 🏡 Calendario Familiar · Liquid Glass

Un calendario familiar para una pantalla en casa (pensado para **Raspberry Pi 3**), con la estética
*Liquid Glass* de Apple y **mando a distancia desde cualquier móvil**. Todo se sincroniza al instante.

- **Pantalla** (`/display`): lo que se ve en la Raspberry, en modo kiosco. También se puede tocar si es táctil.
- **Mando** (`/remote`): web app para el móvil (se puede "añadir a la pantalla de inicio"). Se empareja escaneando un QR.

Sin build, sin bases de datos nativas, solo 2 dependencias (`ws` y `qrcode-svg`). Los datos se guardan en `data/db.json`.

![Pantalla de inicio del calendario](docs/img/pantalla-inicio.jpg)

## 📸 Cómo se ve

**La pantalla** (1080p horizontal, en la Raspberry):

| | |
|---|---|
| ![Calendario mensual](docs/img/pantalla-calendario.jpg) Calendario: vista de mes | ![Vista de semana](docs/img/pantalla-semana.jpg) Vista de semana |
| ![Pizarra](docs/img/pantalla-pizarra.jpg) Pizarra mágica (dibujada desde el móvil) | ![Muro de notas](docs/img/pantalla-notas.jpg) Muro de notas |
| ![Hogar](docs/img/pantalla-hogar.jpg) Compra, tareas y menú semanal | ![Familia](docs/img/pantalla-familia.jpg) Familia: estados, ánimo, estrellas y rutinas |
| ![Más](docs/img/pantalla-mas.jpg) Votaciones, cuentas atrás, cápsula del tiempo y QR | ![Aviso](docs/img/pantalla-aviso.jpg) «¡A cenar!» con las respuestas de los móviles |
| ![Ruleta](docs/img/pantalla-ruleta.jpg) Ruleta de decisiones | ![Modo Raspberry Pi](docs/img/pantalla-inicio-pi.jpg) Calidad «ligera», la que usa la Pi 3 |

**El mando en el móvil:**

![Mando, agenda, pizarra y lista de la compra en el móvil](docs/img/movil.jpg)

<sub>Capturas con datos de ejemplo y el fondo «Blanco». Salvo la de la Pi, están en calidad «ultra» (refracción líquida).</sub>

---

## ✨ El efecto Liquid Glass

Las librerías [liquidGL](https://github.com/naughtyduk/liquidGL) y [LiquidGlass](https://github.com/ybouane/liquidglass)
capturan el DOM a una textura WebGL en cada frame. Es precioso, pero en una Pi 3 iría a pocos fps.
Por eso el proyecto trae su propio motor (`public/shared/glass.js`) inspirado en sus shaders, con 3 niveles:

| Calidad | Cómo funciona | Para |
|---|---|---|
| **Ligera** | Cada panel pinta una copia **pre-desenfocada** del fondo con `background-attachment: fixed`, alineada píxel a píxel → vidrio esmerilado con coste de GPU casi nulo | Raspberry Pi 3 (se elige sola) |
| **Equilibrada** | `backdrop-filter` real (desenfoque + saturación) | Móviles y tablets |
| **Ultra** | **Refracción real**: filtro SVG con un mapa de desplazamiento generado para cada tamaño de panel (bisel tipo *squircle*), **aberración cromática** por canal y brillo especular que sigue al dedo | Ordenadores con Chromium |

Además: borde especular, respuesta "gel" al pulsar y fondos generativos. Por defecto es **Blanco** (tema claro:
vidrio blanco y texto oscuro, como iOS en modo claro); también hay **Nube** (blanco casi puro) y temas oscuros
(Aurora, Atardecer, Océano, Bosque, Noche, Navidad, Caramelo), uno automático según la época/hora, o **una foto familiar**.
Se cambia en el móvil: *Más → Ajustes → Aspecto → Fondo*. La calidad se cambia en *Ajustes*
(o con `?q=ultra` en la URL de la pantalla para probar).

## 📋 Funciones

**Las tres principales**
1. **Calendario** — vistas Mes / Semana / Agenda, eventos de todo el día o con hora, por persona y con colores, repeticiones (diaria, semanal con días concretos, mensual, anual, hasta una fecha) y avisos en pantalla con sonido.
2. **Pizarra mágica** — se dibuja **a la vez desde varios móviles y la pantalla**, en vivo, viendo un "cursor fantasma" con el nombre de quién dibuja. Boli, rotulador, neón, arcoíris y goma; 4 fondos; deshacer; galería de pizarras guardadas.
3. **Muro de notas** — notas de colores, fijadas, para alguien concreto, con letra manuscrita, **notas dibujadas a mano** desde el móvil, que caducan solas, y reacciones ❤️ tocando la nota.

**Y 27 extra**

4. 🧠 **Asistente familiar**: cruza tiempo + agenda + listas ("hoy llueve: paraguas", "mañana se madruga", "el cumple de X es en 3 días", "¿qué cenamos?").
5. 📣 **Llamar a todos con respuesta**: "¡A cenar!" sale a pantalla completa con campana y llega a todos los móviles, que contestan "¡Voy!", "5 min"… y las respuestas aparecen en la pantalla.
6. 🎡 **Ruleta de decisiones**: se lanza desde el móvil y gira en la pantalla (¿quién friega? ¿qué peli?).
7. 💌 **Cápsula del tiempo**: mensajes al futuro **sellados en el servidor** hasta la fecha elegida (nadie puede leerlos antes, ni con la copia de la pantalla).
8. ⏲️ **Temporizadores de cocina**: se ponen desde el móvil, se ven en la pantalla y suenan.
9. 🛒 **Lista de la compra** compartida, por categorías, con cantidades ("2 kg patatas").
10. 🧹 **Tareas con estrellas** ⭐ (diarias, semanales o de una vez) y confeti al completarlas.
11. 🎁 **Recompensas canjeables** con las estrellas, e historial.
12. 🔥 **Rachas** de días seguidos ayudando.
13. 🍽️ **Menú semanal** (comida y cena, dos semanas), con paso de ingredientes a la compra.
14. 📋 **Rutinas para peques** (mañana, noche…) con pasos que se tachan en la pantalla táctil y premio al terminar.
15. 😄 **Termómetro de ánimo**: cada uno marca cómo se siente y se ve la semana.
16. 🚦 **¿Dónde está cada uno?**: estados (en casa, de camino, en el cole…) con mensaje ("llego en 10 min").
17. 🗳️ **Votaciones familiares** con resultados en vivo.
18. ⏳ **Cuentas atrás** para viajes, vacaciones o fiestas.
19. 🎂 **Cumpleaños**: los de la familia salen solos, y en *Agenda → 🎂 Cumpleaños* añades los de abuelos y amigos
    (cada año, con la edad que cumplen si pones el año de nacimiento) y ves cuánto falta para cada uno.
20. 🫙 **Tarro de gratitud**.
21. 💬 **Pregunta del día** para la cena y frase del día.
22. 🖼️ **Álbum y salvapantallas de fotos** (efecto Ken Burns) subidas desde el móvil, o de **una carpeta del USB**
    (como en MagicMirror): se ven todas sus fotos, también las de las subcarpetas, y las que subas se guardan ahí.
23. 🌙 **Modo noche** automático: pantalla casi negra con reloj tenue y el primer plan de mañana.
24. 🌤️ **El tiempo** (Open-Meteo, sin API key): ahora, por horas y 7 días.
25. 📥 **Calendarios externos** de Google / iCloud / Outlook (enlace ICS secreto), y al revés: 📤 **los eventos de la app
    en el calendario del móvil** (suscripción para iPhone, Google Calendar u Outlook, de todos o de una persona).
26. 📶 **WiFi de invitados por QR** y **emparejado del móvil por QR**.
27. 💾 **Copia de seguridad** descargable y restaurable.
28. 📡 **¿Quién está en casa?**: la Raspberry hace «ping» por Bluetooth a los móviles de la familia. Si no hay nadie,
    la pantalla pone las fotos de fondo (o se apaga), y al llegar alguien le saluda con su agenda del día.
29. 🔔 **Avisos en el móvil** (app de la pantalla de inicio en iPhone o Android): «hoy va a llover», «examen en 3 días»,
    tareas, cumpleaños, «¡A cenar!»… aunque la app esté cerrada.
30. 🏷️ **Tipos de evento**: examen, evento, tarea, cumpleaños o **personalizados** (Médico, Partido…), cada uno con su
    emoji y sus propios avisos (cuántos días antes y a qué hora).

## 🚀 Instalación en la Raspberry Pi 3

Necesitas Raspberry Pi OS **con escritorio** (Bookworm) y conexión a Internet.

```bash
git clone https://github.com/nrpp/family-calendar.git
```

```bash
cd family-calendar && bash scripts/install-pi.sh --gpu
```

El instalador pone Node.js y Chromium, crea el servicio del servidor y (con `--gpu`) reserva 128 MB para la GPU.
**Te pregunta qué quieres que arranque solo al encender**:

| Opción | Qué pasa al encender |
|---|---|
| `--arranque=no` | Nada. Lo inicias tú cuando quieras (ideal si usas **MagicMirror** u otra cosa en la pantalla) |
| `--arranque=servidor` | Solo el servidor: el mando del móvil funciona, pero la pantalla no cambia |
| `--arranque=todo` | Servidor + calendario a pantalla completa |

Si detecta MagicMirror, por defecto no toca el arranque. Puedes cambiarlo cuando quieras:

```bash
bash scripts/calendario.sh estado
```

```bash
bash scripts/calendario.sh iniciar
```

```bash
bash scripts/calendario.sh parar
```

```bash
bash scripts/calendario.sh reiniciar
```

Para **actualizar** a la última versión (descarga los cambios y reinicia):

```bash
bash scripts/calendario.sh actualizar
```

```bash
bash scripts/calendario.sh arranque si todo
```

```bash
bash scripts/calendario.sh arranque no todo
```

(en lugar de `todo` puedes poner `servidor` o `pantalla`). Si activas el arranque de la pantalla del calendario,
desactiva el de MagicMirror para que no se peleen por la pantalla (p. ej. `pm2 delete MagicMirror && pm2 save`).
El calendario usa el puerto 3000, así que no choca con MagicMirror (8080).

Con la pantalla abierta, ve a **Más → Conecta tu móvil** y escanea el QR (ya lleva el PIN).
El instalador también te dice la dirección del mando y el PIN.

### Si algo no va bien

- **No se ven los emojis** (salen cuadrados o huecos): a Raspberry Pi OS le falta la fuente de emojis.
  El instalador ya la pone; si instalaste una versión anterior, ejecuta esto y reinicia Chromium:

  ```bash
  sudo apt install -y fonts-noto-color-emoji && fc-cache -f
  ```
- **Va lento al cambiar de apartado**: en la Pi el calendario usa la calidad «Ligera». Si lo abres a mano en
  Chromium (sin `kiosk.sh`), elige *Ligera* en el móvil: *Más → Ajustes → Aspecto → Calidad*, o abre
  `http://localhost:3000/display/?q=lite`.

**Las apps del móvil se actualizan solas:** cada vez que abres el mando, mira si en la Raspberry hay una versión
nueva y, si la hay, se recarga sola. Si algo no aparece, en *Más → Ajustes → Esta app* hay un botón **Recargar la app**.

### Fotos desde un USB

Conecta el USB a la Raspberry (Raspberry Pi OS lo monta solo en `/media/TU_USUARIO/NOMBRE_DEL_USB`) y en el móvil
ve a **Más → Fotos → 📁 Carpeta del USB**: elige la carpeta de la lista o escribe la ruta. Desde ese momento:

- El álbum y el salvapantallas muestran las fotos de esa carpeta (y de sus subcarpetas). Si añades fotos al USB
  desde el ordenador, aparecen solas.
- Las fotos que subes desde el móvil se guardan en el USB (`calendario-FECHA-HORA.jpg`).
- ✕ en una foto que ya estaba en el USB solo la oculta; no borra nada del USB.
- Si quitas el USB, se siguen viendo las fotos subidas antes de elegir la carpeta, y al volver a conectarlo todo
  vuelve en un par de minutos.

### El PIN del mando

Cada móvil mete el PIN **una sola vez**: después queda emparejado (si escaneas el QR de la pantalla, ni siquiera
hace falta, porque el QR ya lleva el PIN). Para que todos los móviles lo vuelvan a pedir:
*Más → Ajustes → Desconectar todos los móviles*. Lo que entra por Cloudflare u otro proxy siempre necesita el PIN.

### ¿Quién está en casa? (Bluetooth)

1. En la Raspberry, una sola vez: `bash scripts/bluetooth.sh` (instala BlueZ y da permiso para el «ping»).
   Con `bash scripts/bluetooth.sh estado` compruebas que está todo bien.
2. En el mando: *Más → 📡 ¿Quién está en casa? → Vincular un móvil*. Eliges de quién es, abres en ese móvil la pantalla
   de Bluetooth (así se deja ver) y pulsas **Buscar**: aparece en el radar y lo tocas. No hace falta emparejarlo.
3. Listo: basta con llevar el Bluetooth encendido. Usar el mando desde la WiFi de casa también cuenta como «en casa».

Puedes elegir qué hace la pantalla cuando no hay nadie (fotos de fondo, apagarse o nada), cuántos minutos sin ver
un móvil hacen falta para darle por ido, si saluda al llegar y cuánto tiempo se queda el saludo. Si llegan varios
a la vez (o mientras se ve el saludo), sale uno solo: «¡Bienvenidos, Mamá y Papá!».

### Avisos en el móvil

Funcionan en la app instalada en la pantalla de inicio, abierta desde **la dirección de Internet** (https), porque
los móviles solo permiten avisos en páginas seguras.
- **iPhone** (iOS 16.4 o más): Safari → Compartir → *Añadir a pantalla de inicio*, abrir desde el icono.
- **Android**: Chrome → *Instalar app* (o *Añadir a pantalla de inicio*).

Después, en *Más → 🔔 Avisos al móvil → Activar*. Cada móvil elige qué recibe (lluvia, avisos de casa, cada tipo de
evento, y si quiere también los de los demás), y en *Cuándo avisar* se decide para toda la familia cuántos días antes
y a qué hora llega cada tipo. Al crear un evento eliges **¿De qué tipo es?** y con *＋ Personalizado* creas los tuyos.
Los calendarios externos (ICS) también tienen tipo: por ejemplo, el calendario del cole como «Examen».

### Festivos

Hay un tipo de evento **🎉 Festivo**. En *Ajustes → Calendarios externos* tienes **🇪🇸 Añadir los festivos de
España** (los nacionales, del calendario público de Google), y cualquier ICS de festivos de tu comunidad o
ayuntamiento se puede añadir con el tipo Festivo. Esos días salen en rojo en el calendario y en la agenda de
Inicio, y el móvil avisa la tarde antes. En los calendarios de festivos se ocultan las «celebraciones» (San Valentín,
el cambio de hora…); se puede desactivar en cada uno.

### Control por voz (Google Home y el móvil)

*Más → 🎙️ Control por voz* (el recuadro «Desde el móvil» de esa página).

- **Desde el móvil:** toca 🎤 y habla, o escribe: «enséñame el calendario», «pon las fotos», «modo noche»,
  «a comer», «enciende la tele»… y **avisos con cualquier texto**: «manda un aviso: bajad a cenar», «avisa de que
  salimos en 5 minutos», «di que la comida está lista». (El micro del navegador solo va por https, desde la web de
  fuera; en casa por la IP usa el 🎤 del teclado, que funciona igual.)
- **Con Google Home:** la Raspberry aparece en la app Google Home como un grupo de «enchufes» (Matter, por la WiFi de
  casa), uno por cada **orden** de la lista: Calendario, Inicio, Pase de fotos, Modo noche, Aviso a comer… «Ok Google,
  enciende Calendario» la ejecuta, y con una **rutina** de Google Home puedes usar la frase que quieras («Ok Google,
  enséñame el calendario»). Para un aviso con tus palabras, crea una orden de tipo «Aviso» con ese texto.
  Google Home no deja pasar texto libre a un aparato, así que los avisos dictados se hacen desde el móvil.
  - Primera vez (gratis, sin tarjeta): en [console.home.google.com](https://console.home.google.com) crea un proyecto y una
    integración de Matter: *Device type* Outlet, *Test VID* 0xFFF1, *Vendor ID* `0xFFF1` y *Product ID* `0x8000`, con la misma cuenta de Google que el altavoz.
  - Luego, en la app Google Home: ＋ → Dispositivo → Matter, y escanea el QR que sale en el mando. Avisará de que es un
    dispositivo «no certificado»: es normal.
  - Va en un proceso aparte (`server/voice-matter.js`, unos 90 MB de RAM, solo si lo activas, con prioridad baja y
    arrancando cuando la pantalla ya está lista; se anuncia solo por la red de casa, no por Tailscale/VPN) y guarda el
    emparejamiento en `data/matter`. Necesita IPv6 en la red de casa (viene activado en Raspberry Pi OS).

### Google Home sin límites (Cloudflare Workers, gratis)

`cloud/google-home` es un Worker de Cloudflare con una integración propia de Google Home (cloud-to-cloud, en modo
prueba, solo para tu cuenta). La Raspberry se conecta ella hacia el Worker (`server/cloudvoice.js`, WebSocket saliente):
en casa no se abre nada. Cada orden de *Control por voz* es un interruptor, sin límite de órdenes por minuto. Para
vincular la cuenta de Google se pide el PIN de la familia (lo comprueba la Raspberry). Todos los datos que hay que
copiar salen en la app: *Control por voz → 🔑 Ver los datos para Cloudflare y Google*.

En el ordenador (Node.js instalado), dentro de `cloud/google-home`:

```
npx wrangler login
npx wrangler deploy
npx wrangler secret put FC_SECRET
```

Luego pega la dirección `https://calendario-voz.….workers.dev` en la app, crea la integración cloud-to-cloud en
console.home.google.com con los datos de la app (icono: `cloud/google-home/icono.png`) y vincúlala en Google Home.

### Google Home con TRIGGERcmd (recomendado en la Pi 3)

Cada orden de *Control por voz* se convierte en un comando del agente de [TRIGGERcmd](https://triggercmd.com)
(`server/triggercmd.js` escribe `commands.json` y respeta los comandos que tengas tuyos). La app Google Home los
enseña como interruptores: «Ok Google, enciende Calendario». Va por Internet, no depende del router, y el comando solo
llama a `http://127.0.0.1/api/voice-press` dentro de la Raspberry (desde fuera no se puede).

1. Cuenta gratis en triggercmd.com e instala el agente en la Raspberry (*Instructions → Raspberry Pi*).
2. `bash scripts/calendario.sh triggercmd` crea los interruptores (luego se actualizan solos).
3. Google Home → ＋ → Dispositivo → Funciona con Google → TRIGGERcmd.

Plan gratis: un ordenador y una orden por minuto.

### ↕️ Mover los recuadros de la pantalla desde el móvil

Cualquier recuadro de la pantalla que tenga más cosas por debajo (agenda, notas, asistente, compra, tareas,
votaciones…) enseña «▼ más» / «▲» y sale en el mando del móvil, en «↕️ Mover en la pantalla», con botones para
subir, bajar o volver arriba. La pantalla recuerda la posición al redibujarse y vuelve arriba sola a los 3 minutos.

### ⭐ Estrellas por voz

Se crea sola una orden «Estrella para …» por cada persona de la familia (también para las que añadáis después):
«Ok Google, enciende Estrella para Peque». Desde el micro del móvil también vale «dale dos estrellas a Peque» o
«quítale una estrella a Peque», y en el editor de órdenes se puede elegir dar o quitar una estrella.

### ⚡ Modo rendimiento

En *Ajustes → Rendimiento* del móvil. Al activarlo:

- El procesador va siempre a su velocidad máxima (gobernador `performance`, `server/perf.js`; al quitarlo vuelve al
  que tenía). Necesita `sudo` sin contraseña, como en Raspberry Pi OS.
- La pantalla va sin animaciones, sombras ni brillos, con el vidrio ligero, el reloj sin segundos y solo pinta la
  pestaña que se ve. El pase de fotos va sin fundidos y cada 20 s, y el álbum enseña menos fotos.
- `kiosk.sh` reabre Chromium con menos procesos y sin tareas de fondo (lo detecta solo en menos de un minuto).
- Se pausa Google Home por Matter (TRIGGERcmd y la nube siguen).

La misma sección enseña la temperatura, la memoria libre, la velocidad del procesador y avisa si le falta corriente
(`vcgencmd get_throttled`), que es lo que más frena a una Pi 3 con un cargador flojo.

### La pantalla se recupera sola

`scripts/kiosk.sh` vigila el navegador: la pantalla avisa al servidor cada 30 s de que sigue viva y, si deja de
hacerlo 2,5 minutos (por ejemplo, porque la Pi 3 se quedó sin memoria y el sistema cerró la página, que se queda en
blanco), la vuelve a abrir. Lo que pasa se apunta en `/tmp/family-calendar-kiosk.log`.

### Pase de fotos fluido en la Raspberry

Las fotos del móvil o del USB (12 Mpx o más) son demasiado grandes para la Pi 3: se quedaba sin memoria de vídeo y
la pantalla parpadeaba en blanco. Ahora la Raspberry hace **una copia pequeña de cada foto** al tamaño de la pantalla
(una sola vez, en segundo plano y con prioridad baja; se guardan en `data/cache/fotos`). Para eso usa `libvips-tools`
(o ImageMagick si ya está), que `calendario.sh actualizar` instala solo. Sin ninguna de las dos, la pantalla las
achica ella misma (va peor, pero sin parpadeos). Además, durante el pase el calendario de detrás deja de pintarse,
en la Pi 3 solo hay fundido (sin zoom) y el reloj no lleva desenfoque.

### Invitados

Para quien viene a menudo (abuelos, la canguro…): *Más → Ajustes → 👋 Invitados*. Se les puede poner foto de perfil, igual que a la familia. Se vincula su móvil en
*¿Quién está en casa?* y, cuando llega, la pantalla le saluda («¡Bienvenida, Abuela Carmen!») y a la familia le llega
«🏡 Ha llegado 👵 Abuela Carmen» (cada móvil puede quitarlo en *Avisos al móvil*). Los invitados no salen en la familia,
no se les asignan eventos ni tareas, no pueden elegirse como perfil en el mando y no cuentan para «nadie en casa».

### PIN de cada perfil

En tu perfil (toca tu foto arriba a la derecha) → «🔓 Poner PIN a mi perfil» (4 a 8 números). Desde entonces, para elegir
tu perfil en cualquier móvil hay que escribirlo; en tu móvil se recuerda hasta que cambies de persona. El PIN se guarda
cifrado en la Raspberry y nunca se envía a los móviles. Si se olvida, para cambiarlo o quitarlo sirve el PIN de la familia.

### Herramientas de casa

En el mando, *Más → 🧰 Herramientas de casa*. Cada herramienta es una lista que se puede añadir, editar, compartir
(por WhatsApp) y, si tiene fechas, avisa sola al móvil y sale en la pantalla:

- **Casa:** 🥫 despensa con caducidad · ⭐ compra habitual (un toque y va a la compra) · 🪴 riego de plantas ·
  🔧 mantenimiento (caldera, filtros…) · 🐾 mascotas · 🚗 coche (ITV, seguro…) · 📦 ¿dónde está? · ☎️ contactos útiles ·
  🤝 préstamos · 🗑️ basura y reciclaje.
- **Salud:** 💊 medicinas con horas de toma · 🩹 botiquín con caducidad · 🩺 citas médicas con historial · 📄 documentos que caducan.
- **Dinero:** 🧾 recibos · 💶 gastos compartidos (quién debe a quién) · 🐷 hucha de los peques.
- **Ocio:** 🎁 deseos y regalos (se reservan sin que el dueño lo vea) · 🍳 recetas (ingredientes a la compra o al menú) ·
  🎬 pelis y series con votos · 📍 planes y sitios · 📚 lecturas · 🧳 listas de equipaje reutilizables.
- **Peques y hábitos:** 🏫 horario del cole · 🔥 hábitos con racha · 🎯 objetivos con progreso · ⏰ recordatorios.

Además: **⏰ Pendientes de casa** en la pantalla (en el asistente del inicio y en *Más*), **☀️ resumen del día** al móvil
(se activa eligiendo la hora), **🔍 buscar en todo** y **💾 copia de seguridad** descargable (sin PIN ni claves).
Las horas de los avisos se eligen al final de *Herramientas de casa*; cada móvil puede quitarlos en *Avisos al móvil*.

### Notificación al llegar a casa

Cuando la Raspberry detecta que alguien llega, además del saludo en la pantalla le llega a su móvil
«🏡 ¡Bienvenida, Ana!» (o «Bienvenido» / «Bienvenido/a», según se elija en su perfil). En Android tiene el
botón «🔕 Parar el aviso»; en Android y en iPhone basta con tocar la notificación para parar el saludo y el
sonido de la pantalla. Cada móvil puede desactivarla en sus avisos («🏡 Al llegar a casa»).

### Avisos en la tele (Samsung)

Con una tele Samsung con Tizen (de 2016 o más nueva) en la misma WiFi, al mandar un aviso la Raspberry **enciende
la tele**, abre en su navegador una página con el aviso en grande (y las respuestas «¡Voy!» en directo) y, al
terminar, la vuelve a apagar si estaba apagada, o vuelve a lo que estabais viendo. Se configura en
*Más → 📺 Tele*: activa en la tele «Encender con el móvil» (Ajustes → General → Red → Ajustes de red experto),
busca la tele y pulsa «Permitir» en ella. Puedes elegir si salen todos los avisos, solo los que marques
«📺 También en la tele» o ninguno, y cuánto tiempo se quedan. La página de la tele solo funciona dentro de casa y
con una clave propia.

### Bienvenida en el móvil

Al abrir la app (o al volver a ella después de 20 minutos) sale una bienvenida con tu foto, el tiempo, tu día,
festivos y cumpleaños, notas para ti, quién está en casa y accesos rápidos. Se desactiva en *Ajustes → Esta app*.

### Sonidos por un altavoz Bluetooth (Google Home)

La Raspberry no tiene altavoz, pero puede usar uno Bluetooth, como un Google Home o Nest. Prepáralo una vez:

```bash
bash scripts/altavoz.sh
```

```bash
bash scripts/calendario.sh reiniciar
```

Luego, en el mando: *Más → 🔊 Sonidos y altavoz → Buscar altavoces*. Antes, pon el Google Home en modo de
vinculación diciéndole «Ok Google, activa el Bluetooth». Toca tu altavoz en la lista y sonará una prueba.
Se reconecta solo si se cae.

Sonidos de la pantalla, cada uno con su interruptor y su botón ▶️ para probarlo: llega alguien (ding · ding · DING),
se va alguien, avisos del móvil, recordatorios de eventos, fin del temporizador, nota nueva, lluvia, puntos y
ruleta, y una campanada cada hora. Hay volumen, horas de silencio (por la noche solo suenan los avisos del móvil y
los temporizadores) y una opción para mantener despierto el altavoz. Para los avisos del móvil eliges cuánto suenan (una vez, unos
segundos o hasta que se cierre) y cuánto se quedan en pantalla; también al mandar un mensaje personalizado.
Cuando llega alguien, el ding · ding · DING suena hasta que se quita el saludo (se puede desactivar).
Para ver si todo está bien:

```bash
bash scripts/altavoz.sh estado
```

En la Raspberry Pi 3 el Bluetooth y el Wi-Fi comparten antena: si el sonido va a tirones, acerca el altavoz o
conecta la Raspberry por cable. El altavoz y el «¿Quién está en casa?» funcionan a la vez: con el altavoz
conectado, los pings a los móviles se hacen con más calma (y no se hacen a quien tiene el mando abierto en la
WiFi de casa), así que una llegada puede tardar algo más en notarse.

### Fotos de perfil

Toca tu avatar (arriba a la derecha del mando) → **📷 Poner foto**: eliges una foto del móvil, la encuadras
(arrastrar y zoom) y se guarda pequeñita. Sale en la pantalla, en los eventos y en todos los móviles.
También desde *Ajustes → Familia → (la persona)*.

### «A-Dentista»: la inicial asigna la persona

Si un evento (de la app o de un calendario ICS) empieza por la inicial de alguien y un guion, como «A-Dentista»,
se asigna a esa persona y se ve como «Dentista». Valen varias: «AP-Cine» o «A/P-Cine». Si dos personas empiezan por
la misma letra, cada uno puede elegir la suya tocando su avatar (arriba a la derecha del mando) o en *Ajustes → Familia*.
Al guardar en Google desde la app se añade la inicial sola, para que no se pierda.

### Guardar eventos en tus calendarios de Google

Las direcciones ICS secretas solo dejan **leer**. Para que, al crear un evento, puedas elegir **«¿En qué calendario?»**
(Familia o uno de tus calendarios ICS de Google, como «Trabajo de Mamá») y se cree de verdad en Google, dale permiso
una vez en *Más → Ajustes → ✍️ Escribir en Google Calendar*: copias un pequeño script, lo pegas en
script.google.com, lo implementas como *Aplicación web* (Ejecutar como: yo · Acceso: cualquier usuario) y pegas su
dirección en la app. Gratis y sin tarjeta. Desde entonces también puedes cambiar y borrar los eventos de esos
calendarios desde la app. El script solo atiende a tu Raspberry (lleva una clave secreta).

### Los eventos en el calendario del iPhone o de Google

En *Más → Ajustes → 📤 En el calendario del móvil* eliges si quieres los eventos de todos o los de una persona y
pulsas **Añadir al iPhone** (se suscribe al momento) o **Añadir a Google Calendar**. Desde entonces lo que creas o
cambias en la app aparece solo en el calendario de verdad. El iPhone lo revisa cada 15 min aprox.; Google, varias
veces al día. Para tener un evento al instante, ábrelo en la app y pulsa **📲 Añadir a mi calendario**.

Usa la dirección de Internet (Cloudflare). Si en Cloudflare tienes una regla que bloquea otros países, Google
Calendar no podrá leerla: añade a la regla la condición *URI Path no empieza por* `/cal/`.

Para quitar los ejemplos que trae la instalación (Cena familiar, Natación, Leche, Pan…): *Ajustes → 🧹 Ejemplos de
la instalación → Quitar los ejemplos*. Solo aparece si queda alguno, y no toca lo que hayas cambiado.

### Probar en un ordenador

```bash
npm install && npm start
```

Abre `http://localhost:3000/display/` (pantalla) y, desde el móvil en la misma WiFi, `http://IP-DEL-ORDENADOR:3000/remote/`.

### Usarlo fuera de casa (con tu dominio en Cloudflare)

Con un **túnel de Cloudflare** el mando se abre en tu dominio (p. ej. `https://tudominio.com`) desde cualquier sitio,
sin abrir puertos en el router. Desde fuera **solo se ve el mando**: la pantalla del calendario, el QR de
emparejar y la WiFi de invitados se quedan en casa.

1. Opcional: pon un PIN de 6 cifras o más (*Más → Ajustes → PIN*). Solo hace falta si activas el emparejado
   desde fuera de casa (ver abajo).
2. En el panel de Cloudflare ve a **Networking → Tunnels → Create a tunnel**, ponle un nombre (`calendario`),
   elige **Debian** y copia el comando que te da (`sudo cloudflared service install eyJ...`).
3. En la Raspberry, pega solo el token (lo que empieza por `eyJ`):

   ```bash
   bash scripts/tunel-cloudflare.sh eyJ...TU_TOKEN...
   ```
4. Vuelve al panel → tu túnel → **Routes → Add route → Published application**:
   - *Subdomain*: vacío para que salga en la página principal (o p. ej. `calendario`)
   - *Domain*: tu dominio
   - *Service URL*: `http://localhost:3000`

   Si tu dominio ya tenía una web en la página principal, Cloudflare avisará de que el nombre ya existe:
   tienes que quitar antes ese registro DNS (o el dominio personalizado de Pages), y la web antigua dejará
   de verse. Si quieres conservarla, usa un subdominio.

Para comprobarlo o quitarlo: `bash scripts/tunel-cloudflare.sh estado` · `bash scripts/tunel-cloudflare.sh quitar`.

**Cada móvil se activa una vez en casa.** Por seguridad, desde Internet no se puede meter el PIN: solo entran
los móviles emparejados en la WiFi de casa. Para activar uno, estando en casa abre el mando con la dirección de
la WiFi y pulsa *Más → Ajustes → Usar fuera de casa → Activar en este móvil*: se abre tu dominio ya emparejado
(guárdalo en la pantalla de inicio del móvil). Si algún día necesitas emparejar desde fuera, hay un interruptor
en Ajustes («Emparejar móviles nuevos desde fuera de casa»); entonces el PIN debe tener 6 cifras o más.

**Móviles y accesos:** en *Más → 🔐 Móviles y accesos* ves cada móvil emparejado (de quién es, qué móvil,
cuándo se usó por última vez y si fue en casa o fuera) y puedes desconectar uno con ✕: deja de funcionar al
instante. Debajo está el registro: emparejados nuevos, activaciones para fuera, PIN incorrectos, intentos de
emparejar desde fuera y conexiones desde Internet, con su IP.

**Menos robots (gratis, sin tarjeta):** en Cloudflare, *Security → WAF → Custom rules*, bloquea los países que
no uses (`Country` `is not in` `Spain`…) y activa *Security → Bots → Bot Fight Mode*.

## 🛠️ Estructura

```
server/index.js      HTTP + WebSocket, acciones (votos, ruleta, avisos, puntos…), tiempo e ICS
server/store.js      almacén JSON con escrituras atómicas (cuida la tarjeta SD)
server/ics.js        importador ICS (RRULE, EXDATE, día completo, zonas horarias)
server/usbphotos.js  carpeta de fotos del USB
server/notify.js     avisos push (lluvia, eventos por tipo, avisos de casa)
server/presence.js   ¿quién está en casa? por Bluetooth
server/calexport.js  los eventos en formato .ics para suscribirse desde el móvil
server/gcal/         escribir en Google Calendar (script de Apps Script y conexión)
public/shared/house.js  herramientas de casa (campos, vencimientos, medicinas, gastos…)
server/voice.js      control por voz: entiende frases y lanza el puente de Google Home (voice-matter.js)
server/tv.js         tele Samsung: buscar, emparejar, encender y enseñar los avisos (página en public/tv/)
server/speaker.js    altavoz Bluetooth: buscar, emparejar, reconectar y elegir la salida de sonido
public/shared/       glass.js (motor Liquid Glass), core.js (sync, fechas, recurrencias), board.js (pizarra), ui.css
public/display/      la pantalla de la Pi
public/remote/       el mando del móvil
docs/img/            capturas de este README
scripts/             instalador, control (calendario.sh), lanzador kiosco, Bluetooth y túnel de Cloudflare
```

Variables de entorno: `PORT` (por defecto 3000) y `FC_DATA_DIR` (carpeta de datos).
