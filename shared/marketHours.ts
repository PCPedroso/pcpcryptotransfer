export const FX_MARKET_TIMEZONE = 'America/Sao_Paulo' as const;
export const FX_MARKET_OPEN_HOUR_BRT = 9;
export const FX_MARKET_CLOSE_HOUR_BRT = 18;
export const FX_MARKET_WINDOW_LABEL = 'Seg–Sex · 09h–18h BRT';

export interface FxMarketStatus {
  isOpen: boolean;
  timezone: typeof FX_MARKET_TIMEZONE;
  windowLabel: string;
  statusLabel: string;
  nextOpenLabel: string;
  secondsUntilOpen: number;
}

const WEEKDAY_TO_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const BRT_PARTS_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: FX_MARKET_TIMEZONE,
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

interface BrtClockParts {
  dayIndex: number;
  hour: number;
  minute: number;
  second: number;
}

export function getBrtClockParts(now: Date = new Date()): BrtClockParts {
  const parts = BRT_PARTS_FORMATTER.formatToParts(now);
  let weekdayStr = 'Mon';
  let hour = 0;
  let minute = 0;
  let second = 0;

  for (const part of parts) {
    if (part.type === 'weekday') weekdayStr = part.value;
    else if (part.type === 'hour') hour = Number(part.value);
    else if (part.type === 'minute') minute = Number(part.value);
    else if (part.type === 'second') second = Number(part.value);
  }

  // Algumas builds ICU retornam "24" à meia-noite com hour12: false
  const normalizedHour = hour === 24 ? 0 : hour;

  return {
    dayIndex: WEEKDAY_TO_INDEX[weekdayStr] ?? 1,
    hour: normalizedHour,
    minute,
    second,
  };
}

/**
 * Avalia se o mercado comercial de dólar USD/BRL (Horário de Brasília) está ativo.
 * Pregão comercial de câmbio à vista/B3: segunda a sexta-feira, das 09:00 às 18:00 BRT.
 */
export function getFxMarketStatus(now: Date = new Date()): FxMarketStatus {
  const { dayIndex, hour, minute, second } = getBrtClockParts(now);
  const secondsOfDay = hour * 3600 + minute * 60 + second;
  const openSec = FX_MARKET_OPEN_HOUR_BRT * 3600;
  const closeSec = FX_MARKET_CLOSE_HOUR_BRT * 3600;
  const isWeekday = dayIndex >= 1 && dayIndex <= 5;
  const isOpen = isWeekday && secondsOfDay >= openSec && secondsOfDay < closeSec;

  if (isOpen) {
    return {
      isOpen: true,
      timezone: FX_MARKET_TIMEZONE,
      windowLabel: FX_MARKET_WINDOW_LABEL,
      statusLabel: 'Mercado comercial ativo',
      nextOpenLabel: 'Em andamento',
      secondsUntilOpen: 0,
    };
  }

  // Dia útil antes das 09:00 BRT
  if (isWeekday && secondsOfDay < openSec) {
    return {
      isOpen: false,
      timezone: FX_MARKET_TIMEZONE,
      windowLabel: FX_MARKET_WINDOW_LABEL,
      statusLabel: 'Pré-abertura comercial',
      nextOpenLabel: 'Hoje 09:00 BRT',
      secondsUntilOpen: openSec - secondsOfDay,
    };
  }

  // Sexta após 18:00, sábado ou domingo
  if (dayIndex === 5 || dayIndex === 6 || dayIndex === 0) {
    const daysUntilMonday = dayIndex === 5 ? 3 : dayIndex === 6 ? 2 : 1;
    const secondsUntilOpen = daysUntilMonday * 86400 - secondsOfDay + openSec;
    return {
      isOpen: false,
      timezone: FX_MARKET_TIMEZONE,
      windowLabel: FX_MARKET_WINDOW_LABEL,
      statusLabel: dayIndex === 5 ? 'Mercado encerrado' : 'Fim de semana',
      nextOpenLabel: 'Seg 09:00 BRT',
      secondsUntilOpen,
    };
  }

  // Segunda a quinta após as 18:00 BRT
  return {
    isOpen: false,
    timezone: FX_MARKET_TIMEZONE,
    windowLabel: FX_MARKET_WINDOW_LABEL,
    statusLabel: 'Fora do horário comercial',
    nextOpenLabel: 'Amanhã 09:00 BRT',
    secondsUntilOpen: 86400 - secondsOfDay + openSec,
  };
}
