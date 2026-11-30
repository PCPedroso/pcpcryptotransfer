import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getFxMarketStatus } from '../shared/marketHours.ts';

describe('shared/marketHours — janela comercial USD/BRL em Brasília (BRT)', () => {
  it('mantém mercado ativo de segunda a sexta entre 09:00 e 17:59:59 BRT', () => {
    // Segunda 09:00:00 BRT = 12:00:00 UTC
    const monOpen = getFxMarketStatus(new Date('2026-11-30T12:00:00Z'));
    assert.equal(monOpen.isOpen, true);
    assert.equal(monOpen.secondsUntilOpen, 0);

    // Sexta 17:59:59 BRT = 20:59:59 UTC
    const friJustBeforeClose = getFxMarketStatus(new Date('2026-11-27T20:59:59Z'));
    assert.equal(friJustBeforeClose.isOpen, true);
    assert.equal(friJustBeforeClose.secondsUntilOpen, 0);
  });

  it('pausa antes das 09:00 BRT e após as 18:00 BRT em dias úteis', () => {
    // Quarta 08:30:00 BRT = 11:30:00 UTC
    const wedPreOpen = getFxMarketStatus(new Date('2026-11-25T11:30:00Z'));
    assert.equal(wedPreOpen.isOpen, false);
    assert.equal(wedPreOpen.nextOpenLabel, 'Hoje 09:00 BRT');
    assert.equal(wedPreOpen.secondsUntilOpen, 30 * 60);

    // Terça 18:00:00 BRT = 21:00:00 UTC
    const tueClose = getFxMarketStatus(new Date('2026-11-24T21:00:00Z'));
    assert.equal(tueClose.isOpen, false);
    assert.equal(tueClose.nextOpenLabel, 'Amanhã 09:00 BRT');
    assert.equal(tueClose.secondsUntilOpen, 15 * 3600);
  });

  it('pausa na sexta após 18:00 BRT e durante todo o fim de semana apontando para segunda 09:00 BRT', () => {
    // Sexta 18:00:00 BRT = 21:00:00 UTC
    const friClose = getFxMarketStatus(new Date('2026-11-27T21:00:00Z'));
    assert.equal(friClose.isOpen, false);
    assert.equal(friClose.nextOpenLabel, 'Seg 09:00 BRT');

    // Sábado 14:00:00 BRT = 17:00:00 UTC
    const sat = getFxMarketStatus(new Date('2026-11-28T17:00:00Z'));
    assert.equal(sat.isOpen, false);
    assert.equal(sat.statusLabel, 'Fim de semana');
    assert.equal(sat.nextOpenLabel, 'Seg 09:00 BRT');

    // Domingo 08:55:00 BRT = 11:55:00 UTC
    const sun = getFxMarketStatus(new Date('2026-11-29T11:55:00Z'));
    assert.equal(sun.isOpen, false);
    assert.equal(sun.statusLabel, 'Fim de semana');
    assert.equal(sun.nextOpenLabel, 'Seg 09:00 BRT');
  });
});
