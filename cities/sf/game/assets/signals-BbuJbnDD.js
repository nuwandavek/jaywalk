/* The colours of the traffic lights: from shared/brain.js when that runs the city, otherwise the game's own. */
import * as own from './signals-own.js';
export const { AMBER, GREEN, HOLD, RED, YELLOW, phase } = own;
const colours = { go: GREEN, hurry: YELLOW, amber: YELLOW, stop: RED }, ours = graph => (globalThis.CABBENCH ?? globalThis.CABPLAY)?.timetable(graph);
export const turn = (node, edge, graph) => ours(graph)?.turn(node, edge) ?? own.turn(node, edge, graph);
export const across = (node, edge, graph) => ours(graph)?.across(node, edge) ?? own.across(node, edge, graph);
export const light = (node, edge, time, graph) => ours(graph) ? colours[ours(graph).cars(node, edge)] : own.light(node, edge, time, graph);
export const walk = (node, edge, time, graph) => ours(graph) ? colours[ours(graph).walk(node, edge)] : own.walk(node, edge, time, graph);
