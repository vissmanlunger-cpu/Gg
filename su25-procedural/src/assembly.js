// =============================================================================
// src/assembly.js — Master Modular Assembly for Sukhoi Su-25 / Su-25SM Frogfoot
// Connects all 9 independent hard-surface modules strictly via src/core/datums.js:
//   fuselage, cockpit, wings, wing_mech, engines, tail, pylons, ordnance, details
// Provides unified Explode-View API, Visibility Inspector, Live Stats, & Animation.
// =============================================================================
import * as THREE from 'three';
import { DATUMS } from './core/datums.js';
import { countStats } from './core/math_loft.js';
import { buildFuselage } from './parts/fuselage.js';
import { buildCockpit } from './parts/cockpit.js';
import { buildWings } from './parts/wings.js';
import { buildWingMech } from './parts/wing_mech.js';
import { buildEngines } from './parts/engines.js';
import { buildTail } from './parts/tail.js';
import { buildPylons } from './parts/pylons.js';
import { buildOrdnance } from './parts/ordnance.js';
import { buildDetails } from './parts/details.js';

const ASSEMBLY_MANIFEST = [
  { key: 'fuselage',  label: 'Фюзеляж и ГШ-30-2',       builder: buildFuselage },
  { key: 'cockpit',   label: 'Кокпит, фонарь и К-36Л',  builder: buildCockpit },
  { key: 'wings',     label: 'Крыло СР-16 и гондолы',   builder: buildWings },
  { key: 'wing_mech', label: 'Механизация и крокодилы', builder: buildWingMech },
  { key: 'engines',   label: 'Двигатели Р-95Ш / Р-195', builder: buildEngines },
  { key: 'tail',      label: 'Оперение и ПТУ',          builder: buildTail },
  { key: 'pylons',    label: 'Пилоны БДЗ-25 / АПУ-60',  builder: buildPylons },
  { key: 'ordnance',  label: 'Вооружение (10 узлов)',   builder: buildOrdnance },
  { key: 'details',   label: 'ПВД, АСО-2В и антенны',   builder: buildDetails }
];

export function buildSu25Assembly(ctx) {
  const root = new THREE.Group();
  root.name = 'su25_frogfoot_assembly';

  const partCtx = {
    datums: DATUMS,
    mats: ctx.mats,
    maps: ctx.maps
  };

  const parts = {};
  const partOrder = [];
  const edgeLines = [];
  const socketRegistry = {
    datums: DATUMS.SOCKETS,
    parts: {}
  };
  const perPartStats = {};

  for (const item of ASSEMBLY_MANIFEST) {
    const built = item.builder(partCtx);
    const holder = new THREE.Group();
    holder.name = `assembly_holder_${item.key}`;
    holder.add(built.group);
    root.add(holder);

    const explodeVec = DATUMS.EXPLODE_VECTORS[item.key] || [0, 0, 0];
    const partStats = built.stats || countStats(built.group);

    parts[item.key] = {
      key: item.key,
      label: item.label,
      holder,
      group: built.group,
      sockets: built.sockets,
      stats: partStats,
      explodeVec,
      animate: built.animate
    };
    partOrder.push(item.key);
    socketRegistry.parts[item.key] = built.sockets;
    perPartStats[item.key] = partStats;

    if (built.group.userData && Array.isArray(built.group.userData.edgeLines)) {
      for (const line of built.group.userData.edgeLines) {
        edgeLines.push(line);
      }
    }
  }

  const totalStats = countStats(root);

  function setExplode(amount) {
    const a = Math.max(0, Math.min(1, amount));
    // Smooth cubic ease-out-in feel for mechanical disassembly inspection
    const eased = a * a * (3 - 2 * a);
    for (const key of partOrder) {
      const p = parts[key];
      p.holder.position.set(
        p.explodeVec[0] * eased,
        p.explodeVec[1] * eased,
        p.explodeVec[2] * eased
      );
    }
  }

  function setPartVisibility(key, visible) {
    if (parts[key]) {
      parts[key].holder.visible = Boolean(visible);
    }
  }

  function update(t, state = {}) {
    if (typeof state.explode === 'number') {
      setExplode(state.explode);
    }
    for (const key of partOrder) {
      const p = parts[key];
      if (typeof p.animate === 'function') {
        p.animate(t, state);
      }
    }
  }

  return {
    root,
    parts,
    partOrder,
    edgeLines,
    sockets: socketRegistry,
    stats: {
      perPart: perPartStats,
      total: totalStats
    },
    setExplode,
    setPartVisibility,
    update
  };
}
