// =============================================================
//  rewards: aplica los efectos de premio de las tragaperras
//  (campo `effect` de cada premio en src/config/slots.js).
//  Para añadir un efecto nuevo: añade un `case` aquí y úsalo como
//  `effect: 'nombre'` en la tabla de premios de un tema.
// =============================================================

import { CONFIG } from './config.js';

/**
 * @param {object} ctx sistemas y acciones de main.js:
 *   player, weapons, buffs, gadgets, ui, addCoins(n), chipShower(machine, n, bursts),
 *   ambush(machine, n), queuePerkPick(opts), grantRelic(), grantCurse(),
 *   healPlayer(n), addMaxHealth(n)
 */
export function createRewards(ctx) {
  const randomBuff = () => {
    const opts = CONFIG.randomBuffs;
    return opts[Math.floor(Math.random() * opts.length)];
  };
  const buffText = (b) => `${CONFIG.buffs[b].icon} ${CONFIG.buffs[b].name} (${CONFIG.buffs[b].duration}s)`;

  /**
   * Aplica el premio de una tirada. Devuelve { detail } para la vista de la máquina.
   */
  function applySlotPrize(id, prize, machine) {
    const cost = machine.lastCost ?? machine.cfg.cost;
    switch (prize.effect ?? id) {
      case 'none':
        return { detail: 'La casa siempre gana...' };
      case 'refund':
        ctx.addCoins(cost);
        return { detail: `+${cost} fichas` };
      case 'chips': {
        const n = Math.max(1, Math.round(cost * (prize.multiplier ?? 2)));
        ctx.chipShower(machine, n, n >= 100 ? 10 : 5);
        return { detail: `+${n} fichas` };
      }
      case 'heal': {
        const h = ctx.healPlayer(prize.full ? ctx.player.maxHealth : prize.amount);
        return { detail: prize.full ? 'Salud al máximo' : `+${Math.round(h)} salud` };
      }
      case 'ammo':
        ctx.weapons.refillAll();
        return { detail: 'Munición al máximo en todas las armas' };
      case 'shield': {
        const amount = prize.amount ?? CONFIG.buffs.shield.amount;
        ctx.buffs.add('shield', amount);
        return { detail: `Escudo de ${amount} puntos` };
      }
      case 'buff': {
        const b = prize.random || !prize.buff ? randomBuff() : prize.buff;
        ctx.buffs.add(b, b === 'shield' ? CONFIG.buffs.shield.amount : 0);
        return { detail: buffText(b) };
      }
      case 'upgrade': {
        const list = [];
        for (let i = 0; i < (prize.count ?? 1); i++) list.push(ctx.weapons.upgradeCurrent());
        return { detail: list.join(' · ') };
      }
      case 'weapon':
        return {
          detail: ctx.weapons.giveRandom({
            minRarity: prize.minRarity ?? null,
            rarityBoost: prize.rarityBoost ?? 1,
            experimental: Boolean(prize.experimental),
          }),
        };
      case 'jam':
        machine.jammed = true;
        return { detail: 'Se ha tragado tus fichas' };
      case 'ambush': {
        const [a, b] = prize.count ?? [2, 4];
        const n = a + Math.floor(Math.random() * (b - a + 1));
        ctx.ambush(machine, n);
        return { detail: `¡${n} hostiles caen del cielo!` };
      }
      case 'jackpot': {
        const w = ctx.weapons.give('legendary', { rarity: 'legendary' });
        ctx.healPlayer(ctx.player.maxHealth);
        ctx.chipShower(machine, prize.chips, 10);
        return { detail: `${w} + cura total + ${prize.chips} fichas` };
      }
      case 'perkPick':
        ctx.queuePerkPick({ title: 'LABORATORIO', subtitle: 'Premio de la tragaperras: elige una mejora' });
        return { detail: 'Elige una mejora al terminar la tirada' };
      case 'relic':
        return { detail: ctx.grantRelic() };
      case 'curse': {
        const text = ctx.grantCurse();
        const n = Math.max(1, Math.round(cost * (prize.multiplier ?? 4)));
        ctx.chipShower(machine, n, 8);
        return { detail: `${text} · +${n} fichas` };
      }
      case 'gadgets':
        ctx.gadgets.refillAll();
        return { detail: 'Todos los gadgets listos' };
      case 'maxHealth': {
        ctx.addMaxHealth(prize.amount ?? 10);
        if (prize.full) ctx.healPlayer(ctx.player.maxHealth);
        return { detail: `+${prize.amount} de vida máxima${prize.full ? ' y cura total' : ''}` };
      }
    }
    return {};
  }

  /** ¿El premio cuenta como apuesta perdida? (estadísticas y progresión) */
  const isLoss = (prize) => prize.effect === 'none' || prize.rarity === 'trap';

  return { applySlotPrize, isLoss };
}
