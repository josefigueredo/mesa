// Catálogo de juegos disponibles en la sala. Para sumar uno: importalo y agregalo acá.
// El id (clave) viaja por la red, así que tiene que ser el mismo en todos los clientes.
// El orden de este objeto es el orden del selector.
import coralia from './coralia/index.js';
import hex from './hex.js';
import reversi from './reversi.js';
import gomoku from './gomoku.js';
import dots from './dots.js';
import mancala from './mancala.js';
import tateti from './tateti.js';

export const GAMES = { coralia, hex, reversi, gomoku, dots, mancala, tateti };

// Juego con el que arranca la sala. null = se elige cuando están todos conectados.
export const DEFAULT_GAME = null;
