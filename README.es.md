# Alerta Precio Realizado Bitcoin

[English](README.md) · **Español**

Extensión de Chrome (Manifest V3) que avisa cuando el precio de Bitcoin está por debajo de su **precio realizado** + 15%.

## Qué hace

- Comprueba el precio de BTC cada minuto (Coinbase, con Binance como respaldo).
- Lo compara con la zona `0 – precio realizado + X%` (por defecto 15%): cualquier precio por debajo de ese límite cuenta como zona.
- **Dentro de la zona:** el icono se pone verde con ✓, el badge muestra "ZONA" y aparece una notificación que no se cierra sola.
- **Fuera de la zona:** el icono se queda gris y el badge muestra la distancia al precio realizado (por ejemplo `+53%`). Opcionalmente avisa también al salir de la zona.
- El popup muestra precio, precio realizado, distancia, límites del rango y una barra con la zona verde.
- Solo avisa cuando cambia el estado, no en cada comprobación.

## Sección Mineros

El popup también estima lo holgados que están los mineros de Bitcoin. Cuenta **solo la electricidad** (sin equipos, alojamiento, personal ni financiación), así que es una estimación aproximada.

- kWh por bloque = `dificultad × 2^32 / 1e12 × eficiencia (J/TH) / 3,6e6`
- Coste por BTC = `kWh × tarifa / BTC por bloque` (recompensa más comisiones, media de los últimos 144 bloques)
- Precio / coste = `precio BTC / coste por BTC`; tarifa de equilibrio = `precio BTC × BTC por bloque / kWh`

Supuestos por defecto: **20 J/TH** y **$0.045/kWh**, estimación de J.P. Morgan de diciembre de 2025 citada por terceros. Ambos se pueden cambiar en los ajustes.

| Estado | Condición |
| --- | --- |
| En estrés | precio/coste < 1,0, o < 1,25 con Hash Ribbons en `Down` |
| Holgados | precio/coste ≥ 1,5 y Hash Ribbons distinto de `Down` |
| Ajustados | el resto |

Para que no oscile, abandonar un estado exige rebasar el umbral en un 2% (los cambios debidos a Hash Ribbons se aplican de inmediato). La sección muestra además el Puell Multiple y el próximo ajuste de dificultad. El aviso opcional (desactivado por defecto) salta solo cuando cambia el estado; describe los datos y no es una señal de compra ni de venta.

## Instalación

1. Clona o descarga este repositorio.
2. Abre `chrome://extensions` y activa el **Modo desarrollador**.
3. Pulsa **Cargar descomprimida** y selecciona la carpeta del repositorio (la que contiene `manifest.json`).
4. Fija el icono en la barra de herramientas para ver el color.

Para probar el aviso sin esperar al mercado, abre el popup > **Ajustes** y sube el rango (por ejemplo a 60%).

## Ajustes

Desde el popup:

- **Rango (%)** por encima del precio realizado (límite superior de la zona).
- **Precio realizado manual** en USD (vacío = automático).
- **Avisar al salir de la zona**.
- **Eficiencia de los mineros** (J/TH, 5–100) y **tarifa eléctrica** (USD/kWh, 0,005–0,5); vacío = valor por defecto.
- **Avisar cuando cambie el estado de los mineros**.

## Fuentes de datos

| Dato | Fuente |
| --- | --- |
| Precio actual | `api.coinbase.com` (respaldo: `api.binance.com`) |
| Precio realizado | `bitcoin-data.com` |
| Dificultad, recompensa por bloque, próximo ajuste | `mempool.space` |
| Hash Ribbons, Puell Multiple | `bitcoin-data.com` |

La API gratuita de bitcoin-data.com entrega el precio realizado con unos **7 días de retraso**. Al ser un indicador que se mueve despacio, el efecto es pequeño. El valor se cachea 6 horas por los límites de la API gratuita y, si la API falla, se usa el último valor guardado y las comprobaciones automáticas no reintentan durante 30 minutos (el botón **Actualizar ahora** sí). También puedes fijar un valor manual en los ajustes.

Los datos mineros de `mempool.space` se cachean 1 hora y los de `bitcoin-data.com` 6 horas (la API gratuita admite 10 peticiones por hora en total). Si una fuente falla, se usa su último valor y no se reintenta durante 30 minutos. El Puell Multiple va con unos 7 días de retraso. La sección necesita el permiso de host `https://mempool.space/*`.

## Archivos

- `manifest.json`: configuración y permisos de la extensión.
- `background.js`: service worker con la comprobación periódica, el icono y las notificaciones.
- `popup.html` / `popup.js`: interfaz del popup y ajustes.
- `icons/`: iconos de la extensión y de la notificación.

## Aviso

Herramienta informativa. No es asesoramiento financiero.
