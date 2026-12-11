# Coralia: reglamento

Juego original para dos jugadores con fichas hexagonales. Cada jugador tiene 10 fichas.

**Objetivo:** rodear la Perla rival. Ganás cuando sus seis casillas vecinas quedan ocupadas, por fichas de cualquier color. Si una misma jugada rodea las dos Perlas, es empate. También es empate si se llega a 200 turnos o si ningún jugador puede mover.

## Turno

En tu turno hacés **una** de estas dos cosas: colocar una ficha de tu reserva o mover una ficha tuya. No hay capturas.

### Colocar
- La primera ficha de la partida va en `[0,0]` y la segunda, pegada a ella.
- Después, la ficha nueva tiene que tocar al menos una ficha tuya y **no puede quedar pegada a la Perla rival**. Sí puede tocar otras fichas rivales.
- Tu Perla tiene que entrar a más tardar en tu **3.er turno**.

### Mover
- Solo podés mover fichas cuando tu Perla ya está en juego.
- **Un solo arrecife:** si al sacar la ficha el arrecife queda partido, no se puede mover.
- **Deslizar:** un paso de A a B (vecinas) es legal si B está libre y **exactamente una** de las dos casillas que comparten A y B está ocupada. Si están las dos ocupadas, el paso está cerrado; si no hay ninguna, la ficha se despegaría del arrecife.

## Fichas

| Ficha | Cant. | Movimiento |
|---|---:|---|
| Perla | 1 | Se desliza un paso. |
| ♞ Caballito | 2 | Salta a una de las 6 casillas a distancia 2 que **no** están en línea recta. Ignora los pasos cerrados, pero tiene que caer pegado al arrecife. |
| 🐙 Pulpo | 2 | Se desliza 1 o 2 pasos, **o** intercambia su lugar con una ficha propia vecina (no con un Erizo ni con otro Pulpo). El intercambio no cambia la forma del arrecife, así que vale aunque el Pulpo esté trabado. |
| 🦀 Cangrejo | 3 | Se desliza en línea recta hacia la izquierda o la derecha (eje `q`), todos los pasos legales que quiera. |
| 🦔 Erizo | 2 | No se mueve nunca. Las fichas **rivales** que se deslizan pueden terminar en una casilla pegada a él, pero no pueden seguir de largo por ahí. No afecta los saltos del Caballito. |

Si no tenés ninguna jugada legal, pasás automáticamente.

## Para ajustar el balance

Todo está en `www/js/game/coralia/rules.js`:

- `KINDS`: cantidad de cada ficha.
- `PERLA_DEADLINE`: en qué turno tiene que entrar la Perla.
- `MAX_TURNS`: tope de turnos antes del empate.
- Movimiento de cada ficha: `legalActions()` (las direcciones del Cangrejo, los pasos del Pulpo, etc.).

Después de cada cambio corré `npm test`. En partidas al azar el ~70 % termina en empate por tope de turnos, lo que es esperable con jugadas aleatorias. Para medir el balance real hay que jugar.
