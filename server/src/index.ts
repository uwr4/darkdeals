import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import crypto from 'crypto';

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

const WIN_SETS_REQUIRED = 5;

type CardKind = 'MONEY' | 'PROPERTY' | 'ACTION';

type PropertyColor =
  | 'BROWN'
  | 'LIGHT_BLUE'
  | 'PINK'
  | 'ORANGE'
  | 'RED'
  | 'YELLOW'
  | 'GREEN'
  | 'DARK_BLUE';

type ActionType =
  | 'PASS_GO'
  | 'DEBT_COLLECTOR'
  | 'BIRTHDAY'
  | 'SLY_DEAL'
  | 'FORCED_DEAL'
  | 'DEAL_BREAKER'
  | 'RENT'
  | 'DOUBLE_THE_RENT'
  | 'JUST_SAY_NO'
  | 'MARKET_SHUFFLE'
  | 'SHADOW_SWAP'
  | 'LOCK_BREAKER'
  | 'RENT_BLACKOUT'
  | 'NIGHT_RAID'
  | 'DARK_CONTRACT';

interface Card {
  id: string;
  title: string;
  kind: CardKind;
  value: number;
  color?: PropertyColor;
  actionType?: ActionType;
  isBlackCard?: boolean;
}

const SET_REQUIREMENTS: Record<PropertyColor, number> = {
  BROWN: 2,
  DARK_BLUE: 2,
  LIGHT_BLUE: 3,
  PINK: 3,
  ORANGE: 3,
  RED: 3,
  YELLOW: 3,
  GREEN: 3,
};

interface PlayerInfo {
  id: string;
  token: string;
  name: string;
  socketId: string;
  isConnected: boolean;
  isBot: boolean;
  hand: Card[];
  bank: Card[];
  properties: Partial<Record<PropertyColor, Card[]>>;
  lockedColors: PropertyColor[];
  rentMultiplier: number;
  rentBlackout: boolean;
}

interface LogEntry {
  id: string;
  text: string;
}

interface RoomInfo {
  roomId: string;
  hostId: string;
  started: boolean;
  winnerId?: string;
  players: PlayerInfo[];
  currentTurnIndex: number;
  actionsRemaining: number;
  mustDiscard: boolean;
  deck: Card[];
  discardPile: Card[];
  logs: LogEntry[];
}

const rooms = new Map<string, RoomInfo>();

function makeCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i++) {
    const ch = chars[Math.floor(Math.random() * chars.length)];
    if (ch) out += ch;
  }
  return rooms.has(out) ? makeCode() : out;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const itemI = copy[i];
    const itemJ = copy[j];
    if (itemI !== undefined && itemJ !== undefined) {
      copy[i] = itemJ;
      copy[j] = itemI;
    }
  }
  return copy;
}

function getDeckMultiplier(playerCount: number): number {
  if (playerCount <= 2) return 1;
  if (playerCount === 3) return 2;
  if (playerCount === 4) return 2;
  return 3;
}

function buildDeck(playerCount = 2): Card[] {
  const mult = getDeckMultiplier(playerCount);
  const cards: Card[] = [];

  const pushMany = (count: number, factory: () => Omit<Card, 'id'>) => {
    const total = count * mult;
    for (let i = 0; i < total; i++) {
      cards.push({ id: crypto.randomUUID(), ...factory() });
    }
  };

  // أوراق الأموال للبنك
  pushMany(6, () => ({ title: '1M', kind: 'MONEY', value: 1 }));
  pushMany(5, () => ({ title: '2M', kind: 'MONEY', value: 2 }));
  pushMany(3, () => ({ title: '3M', kind: 'MONEY', value: 3 }));
  pushMany(3, () => ({ title: '4M', kind: 'MONEY', value: 4 }));
  pushMany(2, () => ({ title: '5M', kind: 'MONEY', value: 5 }));
  pushMany(1, () => ({ title: '10M', kind: 'MONEY', value: 10 }));

  // عقارات سعودية: أحياء ومحطات
  pushMany(1, () => ({ title: 'حي النسيم', kind: 'PROPERTY', value: 1, color: 'BROWN' }));
  pushMany(1, () => ({ title: 'محطة الجنوب', kind: 'PROPERTY', value: 1, color: 'BROWN' }));

  pushMany(1, () => ({ title: 'حي الروضة', kind: 'PROPERTY', value: 1, color: 'LIGHT_BLUE' }));
  pushMany(1, () => ({ title: 'حي الشاطئ', kind: 'PROPERTY', value: 1, color: 'LIGHT_BLUE' }));
  pushMany(1, () => ({ title: 'محطة قطار الحرمين', kind: 'PROPERTY', value: 2, color: 'LIGHT_BLUE' }));

  pushMany(1, () => ({ title: 'حي الحمراء', kind: 'PROPERTY', value: 2, color: 'PINK' }));
  pushMany(1, () => ({ title: 'حي العزيزية', kind: 'PROPERTY', value: 2, color: 'PINK' }));
  pushMany(1, () => ({ title: 'محطة السليمانية', kind: 'PROPERTY', value: 2, color: 'PINK' }));

  pushMany(1, () => ({ title: 'حي الفيصلية', kind: 'PROPERTY', value: 2, color: 'ORANGE' }));
  pushMany(1, () => ({ title: 'حي الصفا', kind: 'PROPERTY', value: 2, color: 'ORANGE' }));
  pushMany(1, () => ({ title: 'محطة مترو الشرق', kind: 'PROPERTY', value: 2, color: 'ORANGE' }));

  pushMany(1, () => ({ title: 'حي الياسمين', kind: 'PROPERTY', value: 3, color: 'RED' }));
  pushMany(1, () => ({ title: 'حي النرجس', kind: 'PROPERTY', value: 3, color: 'RED' }));
  pushMany(1, () => ({ title: 'محطة مترو الشمال', kind: 'PROPERTY', value: 3, color: 'RED' }));

  pushMany(1, () => ({ title: 'حي الملقا', kind: 'PROPERTY', value: 3, color: 'YELLOW' }));
  pushMany(1, () => ({ title: 'حي السلامة', kind: 'PROPERTY', value: 3, color: 'YELLOW' }));
  pushMany(1, () => ({ title: 'محطة المطار', kind: 'PROPERTY', value: 3, color: 'YELLOW' }));

  pushMany(1, () => ({ title: 'حي السليمانية', kind: 'PROPERTY', value: 4, color: 'GREEN' }));
  pushMany(1, () => ({ title: 'حي الخبر الشمالية', kind: 'PROPERTY', value: 4, color: 'GREEN' }));
  pushMany(1, () => ({ title: 'محطة القطار السريع', kind: 'PROPERTY', value: 4, color: 'GREEN' }));

  pushMany(1, () => ({ title: 'حي العليا', kind: 'PROPERTY', value: 4, color: 'DARK_BLUE' }));
  pushMany(1, () => ({ title: 'محطة مترو العليا المركزية', kind: 'PROPERTY', value: 5, color: 'DARK_BLUE' }));

  // أوراق الأكشن وإعادة خلط السوق
  pushMany(5, () => ({ title: 'اسحب كرتين', kind: 'ACTION', value: 1, actionType: 'PASS_GO' }));
  pushMany(4, () => ({ title: 'تحصيل إيجار', kind: 'ACTION', value: 1, actionType: 'RENT' }));
  pushMany(2, () => ({
    title: 'إعادة خلط السوق',
    kind: 'ACTION',
    value: 2,
    actionType: 'MARKET_SHUFFLE',
  }));

  pushMany(3, () => ({
    title: 'صفقة قسرية (مبادلة)',
    kind: 'ACTION',
    value: 3,
    actionType: 'FORCED_DEAL',
  }));

  pushMany(3, () => ({
    title: 'عيد ميلادي (2M)',
    kind: 'ACTION',
    value: 2,
    actionType: 'BIRTHDAY',
  }));

  pushMany(3, () => ({
    title: 'صفقة ذكية (سرقة عقار)',
    kind: 'ACTION',
    value: 3,
    actionType: 'SLY_DEAL',
  }));

  // أوراق الظلام السوداء
  pushMany(3, () => ({
    title: '⚫ مضاعفة الإيجار السوداء (x2)',
    kind: 'ACTION',
    value: 2,
    actionType: 'DOUBLE_THE_RENT',
    isBlackCard: true,
  }));

  pushMany(2, () => ({
    title: '⚫ صفقة قاضية (سرقة مجموعة)',
    kind: 'ACTION',
    value: 5,
    actionType: 'DEAL_BREAKER',
    isBlackCard: true,
  }));

  pushMany(3, () => ({
    title: '⚫ حصار مالي (5M)',
    kind: 'ACTION',
    value: 4,
    actionType: 'DEBT_COLLECTOR',
    isBlackCard: true,
  }));

  pushMany(2, () => ({
    title: '⚫ صفقة الظل (تبديل البنك)',
    kind: 'ACTION',
    value: 4,
    actionType: 'SHADOW_SWAP',
    isBlackCard: true,
  }));

  pushMany(2, () => ({
    title: '⚫ كسر القفل (سرقة مقفل)',
    kind: 'ACTION',
    value: 5,
    actionType: 'LOCK_BREAKER',
    isBlackCard: true,
  }));

  pushMany(2, () => ({
    title: '⚫ حظر الإيجار',
    kind: 'ACTION',
    value: 3,
    actionType: 'RENT_BLACKOUT',
    isBlackCard: true,
  }));

  pushMany(2, () => ({
    title: '⚫ غارة الليل (سحب كرت)',
    kind: 'ACTION',
    value: 3,
    actionType: 'NIGHT_RAID',
    isBlackCard: true,
  }));

  pushMany(2, () => ({
    title: '⚫ عقد الظلام (3M ← 3 كروت)',
    kind: 'ACTION',
    value: 3,
    actionType: 'DARK_CONTRACT',
    isBlackCard: true,
  }));

  pushMany(4, () => ({
    title: '⚫ ارفض! (صد قاطع)',
    kind: 'ACTION',
    value: 4,
    actionType: 'JUST_SAY_NO',
    isBlackCard: true,
  }));

  return shuffle(cards);
}

function drawCards(room: RoomInfo, player: PlayerInfo, count: number) {
  for (let i = 0; i < count; i++) {
    if (room.deck.length === 0) {
      if (room.discardPile.length === 0) break;
      room.deck = shuffle(room.discardPile);
      room.discardPile = [];
    }
    const card = room.deck.pop();
    if (card) player.hand.push(card);
  }
}

function addLog(room: RoomInfo, text: string) {
  room.logs.unshift({ id: crypto.randomUUID(), text });
  if (room.logs.length > 50) room.logs.pop();
}

function isSetComplete(color: PropertyColor, cards: Card[] | undefined): boolean {
  return Boolean(cards && cards.length >= SET_REQUIREMENTS[color]);
}

function syncLockedSets(room: RoomInfo, player: PlayerInfo) {
  for (const [color, cards] of Object.entries(player.properties) as [PropertyColor, Card[] | undefined][]) {
    if (isSetComplete(color, cards) && !player.lockedColors.includes(color)) {
      player.lockedColors.push(color);
      addLog(room, `🔒 تم قفل مجموعة (${color}) لدى ${player.name} وحمايتها من الصفقات العادية!`);
    }
  }
}

function getCompletedSetsCount(properties: Partial<Record<PropertyColor, Card[]>>): number {
  let count = 0;
  for (const [color, cards] of Object.entries(properties) as [PropertyColor, Card[] | undefined][]) {
    if (isSetComplete(color, cards)) count++;
  }
  return count;
}

function getTotalPropertiesCount(properties: Partial<Record<PropertyColor, Card[]>>): number {
  let total = 0;
  for (const cards of Object.values(properties)) {
    if (cards) total += cards.length;
  }
  return total;
}

function calculateRentAmount(properties: Partial<Record<PropertyColor, Card[]>>, multiplier = 1): number {
  const total = getTotalPropertiesCount(properties);
  const completed = getCompletedSetsCount(properties);
  if (total === 0) return 0;
  let base = 2;
  if (completed >= 1 || total >= 5) base = 7;
  else if (total >= 3) base = 4;
  return base * multiplier;
}

function findFirstUnlockedIncompleteProperty(
  player: PlayerInfo
): { color: PropertyColor; index: number } | null {
  for (const [color, pCards] of Object.entries(player.properties) as [PropertyColor, Card[] | undefined][]) {
    if (player.lockedColors.includes(color)) continue;
    if (pCards && pCards.length > 0 && !isSetComplete(color, pCards)) {
      return { color, index: pCards.length - 1 };
    }
  }
  return null;
}

function findFirstUnlockedCompleteSetColor(player: PlayerInfo): PropertyColor | null {
  for (const [color, pCards] of Object.entries(player.properties) as [PropertyColor, Card[] | undefined][]) {
    if (player.lockedColors.includes(color)) continue;
    if (isSetComplete(color, pCards)) return color;
  }
  return null;
}

function findFirstCompleteSetColor(player: PlayerInfo): PropertyColor | null {
  for (const [color, pCards] of Object.entries(player.properties) as [PropertyColor, Card[] | undefined][]) {
    if (isSetComplete(color, pCards)) return color;
  }
  return null;
}

function checkWinner(room: RoomInfo, player: PlayerInfo): boolean {
  syncLockedSets(room, player);
  if (getCompletedSetsCount(player.properties) >= WIN_SETS_REQUIRED) {
    room.winnerId = player.id;
    addLog(
      room,
      `🏆 فاز ${player.name} باللعبة بعد إكمال وقفل ${WIN_SETS_REQUIRED} مجموعات عقارية!`
    );
    return true;
  }
  return false;
}

function tryBlockWithJustSayNo(
  room: RoomInfo,
  victim: PlayerInfo,
  attacker: PlayerInfo,
  actionLabel: string
): boolean {
  const jsnIndex = victim.hand.findIndex((c) => c.actionType === 'JUST_SAY_NO');
  if (jsnIndex === -1) return false;
  const [jsnCard] = victim.hand.splice(jsnIndex, 1);
  if (!jsnCard) return false;
  room.discardPile.push(jsnCard);
  addLog(room, `🛡️ تصدى ${victim.name} لـ (${actionLabel}) من ${attacker.name} بكرت "ارفض!"`);
  return true;
}

function payBankAmount(
  room: RoomInfo,
  payer: PlayerInfo,
  amount: number,
  receiver?: PlayerInfo
): { paid: number; enough: boolean } {
  const bankSum = payer.bank.reduce((sum, c) => sum + c.value, 0);
  if (bankSum < amount) {
    return { paid: 0, enough: false };
  }

  let remaining = amount;
  const keptBank: Card[] = [];

  for (const card of payer.bank) {
    if (remaining > 0) {
      remaining -= card.value;
      if (receiver) {
        receiver.bank.push(card);
      } else {
        room.discardPile.push(card);
      }
    } else {
      keptBank.push(card);
    }
  }

  payer.bank = keptBank;
  return { paid: amount, enough: true };
}

function collectMoneyFromPlayer(
  room: RoomInfo,
  payer: PlayerInfo,
  receiver: PlayerInfo,
  amount: number
): number {
  let remaining = amount;
  const keptBank: Card[] = [];

  for (const card of payer.bank) {
    if (remaining > 0) {
      remaining -= card.value;
      receiver.bank.push(card);
    } else {
      keptBank.push(card);
    }
  }

  payer.bank = keptBank;
  return amount - Math.max(0, remaining);
}

function syncRoom(room: RoomInfo) {
  const currentPlayer = room.players[room.currentTurnIndex];

  const publicPlayers = room.players.map((p) => ({
    id: p.id,
    name: p.name,
    isConnected: p.isConnected,
    isBot: p.isBot,
    handCount: p.hand.length,
    bank: p.bank,
    bankTotal: p.bank.reduce((sum, c) => sum + c.value, 0),
    properties: p.properties,
    lockedColors: p.lockedColors,
    completedSetsCount: getCompletedSetsCount(p.properties),
    rentMultiplier: p.rentMultiplier,
    rentBlackout: p.rentBlackout,
  }));

  for (const p of room.players) {
    if (p.isBot) continue;
    io.to(p.socketId).emit('state:sync', {
      roomId: room.roomId,
      hostId: room.hostId,
      started: room.started,
      winnerId: room.winnerId,
      winSetsRequired: WIN_SETS_REQUIRED,
      currentTurnPlayerId: currentPlayer?.id ?? '',
      actionsRemaining: room.actionsRemaining,
      mustDiscard: room.mustDiscard,
      deckCount: room.deck.length,
      myHand: p.hand,
      players: publicPlayers,
      logs: room.logs,
    });
  }
}

function startNextTurn(room: RoomInfo) {
  if (room.players.length === 0) return;

  const prev = room.players[room.currentTurnIndex];
  if (prev) prev.rentMultiplier = 1;

  room.currentTurnIndex = (room.currentTurnIndex + 1) % room.players.length;
  room.actionsRemaining = 3;
  room.mustDiscard = false;
  const next = room.players[room.currentTurnIndex];
  if (!next) return;

  next.rentMultiplier = 1;
  next.rentBlackout = false;
  const drawCount = next.hand.length === 0 ? 5 : 2;
  drawCards(room, next, drawCount);
  addLog(room, `الدور الآن عند ${next.name} (سحب ${drawCount} كروت)`);

  if (next.isBot && !room.winnerId) {
    runBotTurn(room, next);
  }
}

function advanceIfTurnFinished(room: RoomInfo, player: PlayerInfo) {
  if (room.winnerId) return;
  if (room.actionsRemaining <= 0) {
    if (player.hand.length > 7) {
      room.mustDiscard = true;
      addLog(room, `انتهت حركات ${player.name}، يجب التخلص من الكروت الزائدة عن 7 قبل انتقال الدور`);
    } else {
      startNextTurn(room);
    }
  }
}

function runBotTurn(room: RoomInfo, bot: PlayerInfo) {
  setTimeout(() => {
    if (!room.started || room.winnerId) return;
    if (room.players[room.currentTurnIndex]?.id !== bot.id) return;

    while (room.actionsRemaining > 0 && !room.winnerId) {
      const propIndex = bot.hand.findIndex((c) => c.kind === 'PROPERTY' && c.color);
      if (propIndex !== -1) {
        const [card] = bot.hand.splice(propIndex, 1);
        if (card && card.color) {
          if (!bot.properties[card.color]) bot.properties[card.color] = [];
          bot.properties[card.color]!.push(card);
          room.actionsRemaining--;
          addLog(room, `🤖 أنزل ${bot.name} (${card.title}) في ممتلكاته`);
          if (checkWinner(room, bot)) break;
        }
        continue;
      }

      const passGoIdx = bot.hand.findIndex((c) => c.actionType === 'PASS_GO');
      if (passGoIdx !== -1) {
        const [card] = bot.hand.splice(passGoIdx, 1);
        if (card) {
          room.discardPile.push(card);
          room.actionsRemaining--;
          drawCards(room, bot, 2);
          addLog(room, `🤖 لعب ${bot.name} "اسحب كرتين"`);
        }
        continue;
      }

      const rentIdx = bot.hand.findIndex((c) => c.actionType === 'RENT');
      const rentDue = calculateRentAmount(bot.properties, bot.rentMultiplier);
      const target = room.players.find((p) => p.id !== bot.id);
      if (rentIdx !== -1 && rentDue > 0 && target) {
        if (target.rentBlackout) {
          addLog(room, `🚫 ${target.name} محمي بحظر الإيجار ولا يدفع إيجاراً لـ ${bot.name}`);
          break;
        }
        const [card] = bot.hand.splice(rentIdx, 1);
        if (card) {
          room.discardPile.push(card);
          room.actionsRemaining--;
          bot.rentMultiplier = 1;
          if (!tryBlockWithJustSayNo(room, target, bot, `إيجار ${rentDue}M`)) {
            const paid = collectMoneyFromPlayer(room, target, bot, rentDue);
            addLog(room, `🤖 حصّل ${bot.name} إيجاراً بقيمة ${paid}M من ${target.name}`);
          }
        }
        continue;
      }

      const moneyIdx = bot.hand.findIndex((c) => c.kind === 'MONEY');
      if (moneyIdx !== -1) {
        const [card] = bot.hand.splice(moneyIdx, 1);
        if (card) {
          bot.bank.push(card);
          room.actionsRemaining--;
          addLog(room, `🤖 أودع ${bot.name} (${card.title}) في بنكه`);
        }
        continue;
      }

      break;
    }

    while (bot.hand.length > 7) {
      const discarded = bot.hand.pop();
      if (discarded) {
        room.discardPile.push(discarded);
        addLog(room, `🤖 تخلص ${bot.name} من كرت زائد`);
      }
    }

    if (!room.winnerId) {
      startNextTurn(room);
    }
    syncRoom(room);
  }, 1200);
}

function initGameMatch(room: RoomInfo) {
  const firstPlayer = room.players[0];
  if (!firstPlayer) return;

  room.deck = buildDeck(room.players.length);
  room.discardPile = [];
  delete room.winnerId;
  room.started = true;
  room.currentTurnIndex = 0;
  room.actionsRemaining = 3;
  room.mustDiscard = false;

  for (const p of room.players) {
    p.hand = [];
    p.bank = [];
    p.properties = {};
    p.lockedColors = [];
    p.rentMultiplier = 1;
    p.rentBlackout = false;
    drawCards(room, p, 5);
  }

  drawCards(room, firstPlayer, 2);
  addLog(
    room,
    `بدأت الجولة! الفوز يتطلب إكمال وقفل ${WIN_SETS_REQUIRED} مجموعات • الدور عند ${firstPlayer.name}`
  );
  syncRoom(room);

  if (firstPlayer.isBot) {
    runBotTurn(room, firstPlayer);
  }
}

io.on('connection', (socket) => {
  socket.on('room:create', (data: { playerName?: string } = {}) => {
    const name = (data.playerName || '').trim() || 'لاعب 1';
    const roomId = makeCode();
    const playerId = crypto.randomUUID();
    const token = crypto.randomUUID();

    const room: RoomInfo = {
      roomId,
      hostId: playerId,
      started: false,
      players: [
        {
          id: playerId,
          token,
          name,
          socketId: socket.id,
          isConnected: true,
          isBot: false,
          hand: [],
          bank: [],
          properties: {},
          lockedColors: [],
          rentMultiplier: 1,
          rentBlackout: false,
        },
      ],
      currentTurnIndex: 0,
      actionsRemaining: 3,
      mustDiscard: false,
      deck: [],
      discardPile: [],
      logs: [],
    };

    addLog(room, `أنشأ ${name} الغرفة (${roomId})`);
    rooms.set(roomId, room);
    socket.join(roomId);
    socket.emit('room:created', { roomId, playerId, token });
    syncRoom(room);
  });

  socket.on('room:join', (data: { roomId?: string; playerName?: string; token?: string } = {}) => {
    const code = (data.roomId || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      socket.emit('action:error', { message: 'الغرفة غير موجودة' });
      return;
    }

    if (data.token) {
      const existing = room.players.find((p) => p.token === data.token);
      if (existing) {
        existing.socketId = socket.id;
        existing.isConnected = true;
        socket.join(code);
        syncRoom(room);
        return;
      }
    }

    if (room.started) {
      socket.emit('action:error', { message: 'اللعبة بدأت بالفعل' });
      return;
    }

    const name = (data.playerName || '').trim() || `لاعب ${room.players.length + 1}`;
    const playerId = crypto.randomUUID();
    const token = crypto.randomUUID();

    room.players.push({
      id: playerId,
      token,
      name,
      socketId: socket.id,
      isConnected: true,
      isBot: false,
      hand: [],
      bank: [],
      properties: {},
      lockedColors: [],
      rentMultiplier: 1,
      rentBlackout: false,
    });

    addLog(room, `انضم ${name} إلى الغرفة`);
    socket.join(code);
    socket.emit('room:created', { roomId: code, playerId, token });
    syncRoom(room);
  });

  socket.on('room:add_bot', (data: { roomId?: string; token?: string } = {}) => {
    const room = rooms.get((data.roomId || '').trim().toUpperCase());
    if (!room || room.started) return;
    const host = room.players.find((p) => p.id === room.hostId);
    if (!host || host.token !== data.token) return;
    if (room.players.length >= 5) {
      socket.emit('action:error', { message: 'الحد الأقصى 5 لاعبين في الغرفة' });
      return;
    }

    const botNumber = room.players.filter((p) => p.isBot).length + 1;
    room.players.push({
      id: crypto.randomUUID(),
      token: crypto.randomUUID(),
      name: `بوت ذكي ${botNumber} 🤖`,
      socketId: '',
      isConnected: true,
      isBot: true,
      hand: [],
      bank: [],
      properties: {},
      lockedColors: [],
      rentMultiplier: 1,
      rentBlackout: false,
    });

    addLog(room, `تمت إضافة بوت ذكي ${botNumber} إلى الغرفة`);
    syncRoom(room);
  });

  socket.on(
    'room:kick',
    (data: { roomId?: string; token?: string; targetPlayerId?: string } = {}) => {
      const code = (data.roomId || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) return;

      const host = room.players.find((p) => p.id === room.hostId);
      if (!host || host.token !== data.token) {
        socket.emit('action:error', { message: 'فقط مضيف الغرفة يمكنه طرد اللاعبين' });
        return;
      }

      if (!data.targetPlayerId || data.targetPlayerId === host.id) {
        socket.emit('action:error', { message: 'لا يمكنك طرد نفسك' });
        return;
      }

      const targetIdx = room.players.findIndex((p) => p.id === data.targetPlayerId);
      if (targetIdx === -1) return;

      const [kickedPlayer] = room.players.splice(targetIdx, 1);
      if (!kickedPlayer) return;

      const returnedProps: Card[] = [];
      for (const cards of Object.values(kickedPlayer.properties)) {
        if (cards) returnedProps.push(...cards);
      }
      room.discardPile.push(...kickedPlayer.hand, ...kickedPlayer.bank, ...returnedProps);

      if (!kickedPlayer.isBot && kickedPlayer.socketId) {
        const targetSocket = io.sockets.sockets.get(kickedPlayer.socketId);
        targetSocket?.leave(code);
        io.to(kickedPlayer.socketId).emit('room:kicked', {
          reason: 'تم طردك من الغرفة بواسطة المضيف.',
        });
      }

      addLog(room, `🚫 قام ${host.name} بطرد ${kickedPlayer.name} من الغرفة`);

      if (room.players.length === 0) {
        rooms.delete(code);
        return;
      }

      if (room.started && !room.winnerId) {
        if (targetIdx < room.currentTurnIndex) {
          room.currentTurnIndex = Math.max(0, room.currentTurnIndex - 1);
        } else if (targetIdx === room.currentTurnIndex) {
          room.currentTurnIndex = room.currentTurnIndex % room.players.length;
          room.actionsRemaining = 3;
          room.mustDiscard = false;
          const nextTurnPlayer = room.players[room.currentTurnIndex];
          if (nextTurnPlayer) {
            nextTurnPlayer.rentMultiplier = 1;
            nextTurnPlayer.rentBlackout = false;
            const drawCount = nextTurnPlayer.hand.length === 0 ? 5 : 2;
            drawCards(room, nextTurnPlayer, drawCount);
            addLog(room, `الدور الآن عند ${nextTurnPlayer.name} (سحب ${drawCount} كروت)`);
            if (nextTurnPlayer.isBot) {
              runBotTurn(room, nextTurnPlayer);
            }
          }
        } else {
          room.currentTurnIndex = room.currentTurnIndex % room.players.length;
        }
      } else {
        room.currentTurnIndex = room.currentTurnIndex % room.players.length;
      }

      syncRoom(room);
    }
  );

  socket.on('game:start', (data: { roomId?: string; token?: string } = {}) => {
    const room = rooms.get((data.roomId || '').trim().toUpperCase());
    if (!room) return;
    const host = room.players.find((p) => p.id === room.hostId);
    if (!host || host.token !== data.token) return;
    if (room.players.length < 2) {
      socket.emit('action:error', { message: 'يلزم لاعبان على الأقل (أو أضف بوت ذكي)' });
      return;
    }
    initGameMatch(room);
  });

  socket.on('game:restart', (data: { roomId?: string; token?: string } = {}) => {
    const room = rooms.get((data.roomId || '').trim().toUpperCase());
    if (!room) return;
    const host = room.players.find((p) => p.id === room.hostId);
    if (!host || host.token !== data.token) return;
    addLog(room, `🔄 بدأ المضيف جولة جديدة!`);
    initGameMatch(room);
  });

  socket.on(
    'turn:play_card',
    (
      data: {
        roomId?: string;
        token?: string;
        cardId?: string;
        playAs?: 'BANK' | 'PROPERTY' | 'ACTION';
        targetPlayerId?: string;
      } = {}
    ) => {
      const room = rooms.get((data.roomId || '').trim().toUpperCase());
      if (!room || !room.started || room.winnerId) return;

      const current = room.players[room.currentTurnIndex];
      if (!current || current.token !== data.token) return;

      if (room.mustDiscard) {
        socket.emit('action:error', { message: 'تخلص من الكروت الزائدة عن 7 أولاً' });
        return;
      }

      if (room.actionsRemaining <= 0) {
        socket.emit('action:error', { message: 'انتهت حركاتك الثلاث في هذا الدور' });
        return;
      }

      const cardIndex = current.hand.findIndex((c) => c.id === data.cardId);
      if (cardIndex === -1) return;
      const card = current.hand[cardIndex];
      if (!card) return;

      if (data.playAs === 'BANK') {
        if (card.kind === 'PROPERTY') {
          socket.emit('action:error', { message: 'لا يمكن وضع كرت العقار في البنك' });
          return;
        }
        const [bankCard] = current.hand.splice(cardIndex, 1);
        if (!bankCard) return;
        current.bank.push(bankCard);
        room.actionsRemaining--;
        addLog(room, `أودع ${current.name} (${bankCard.title}) في بنكه`);
      } else if (data.playAs === 'PROPERTY') {
        if (card.kind !== 'PROPERTY' || !card.color) {
          socket.emit('action:error', { message: 'هذا الكرت ليس عقاراً' });
          return;
        }
        const [propCard] = current.hand.splice(cardIndex, 1);
        if (!propCard || !propCard.color) return;
        if (!current.properties[propCard.color]) current.properties[propCard.color] = [];
        current.properties[propCard.color]!.push(propCard);
        room.actionsRemaining--;
        addLog(room, `أنزل ${current.name} (${propCard.title}) في ممتلكاته`);
        checkWinner(room, current);
      } else if (data.playAs === 'ACTION') {
        if (card.kind !== 'ACTION') {
          socket.emit('action:error', { message: 'هذا الكرت ليس كرت أكشن' });
          return;
        }

        if (card.actionType === 'PASS_GO') {
          const [actionCard] = current.hand.splice(cardIndex, 1);
          if (!actionCard) return;
          room.discardPile.push(actionCard);
          room.actionsRemaining--;
          drawCards(room, current, 2);
          addLog(room, `لعب ${current.name} "اسحب كرتين" وسحب كرتين إضافيين`);
        } else if (card.actionType === 'MARKET_SHUFFLE') {
          const [actionCard] = current.hand.splice(cardIndex, 1);
          if (!actionCard) return;
          room.discardPile.push(actionCard);
          room.actionsRemaining--;
          room.deck = shuffle([...room.deck, ...room.discardPile]);
          room.discardPile = [];
          drawCards(room, current, 2);
          addLog(room, `🔀 أعاد ${current.name} خلط السوق بالكامل وسحب كرتين إضافيين!`);
        } else if (card.actionType === 'DARK_CONTRACT') {
          const payment = payBankAmount(room, current, 3);
          if (!payment.enough) {
            socket.emit('action:error', { message: 'تحتاج إلى 3M في بنكك لتفعيل عقد الظلام' });
            return;
          }
          const [actionCard] = current.hand.splice(cardIndex, 1);
          if (!actionCard) return;
          room.discardPile.push(actionCard);
          room.actionsRemaining--;
          drawCards(room, current, 3);
          addLog(room, `⚫ أبرم ${current.name} عقد الظلام ودفع 3M مقابل سحب 3 كروت!`);
        } else if (card.actionType === 'DOUBLE_THE_RENT') {
          const [actionCard] = current.hand.splice(cardIndex, 1);
          if (!actionCard) return;
          room.discardPile.push(actionCard);
          room.actionsRemaining--;
          current.rentMultiplier *= 2;
          addLog(room, `⚡ فعّل ${current.name} مضاعفة الإيجار (x${current.rentMultiplier}) لكرت الإيجار القادم!`);
        } else if (card.actionType === 'RENT_BLACKOUT') {
          const target = room.players.find((p) => p.id === data.targetPlayerId && p.id !== current.id);
          if (!target) {
            socket.emit('action:error', { message: 'اختر الخصم المستهدف لحظر الإيجار عليه' });
            return;
          }
          const [actionCard] = current.hand.splice(cardIndex, 1);
          if (!actionCard) return;
          room.discardPile.push(actionCard);
          room.actionsRemaining--;
          if (!tryBlockWithJustSayNo(room, target, current, 'حظر الإيجار')) {
            target.rentBlackout = true;
            addLog(room, `⚫ فرض ${current.name} حظر الإيجار على ${target.name} حتى دوره القادم!`);
          }
        } else if (card.actionType === 'SHADOW_SWAP') {
          const target = room.players.find((p) => p.id === data.targetPlayerId && p.id !== current.id);
          if (!target) {
            socket.emit('action:error', { message: 'اختر الخصم المستهدف لتبديل البنك معه' });
            return;
          }
          const [actionCard] = current.hand.splice(cardIndex, 1);
          if (!actionCard) return;
          room.discardPile.push(actionCard);
          room.actionsRemaining--;
          if (!tryBlockWithJustSayNo(room, target, current, 'صفقة الظل')) {
            const tempBank = current.bank;
            current.bank = target.bank;
            target.bank = tempBank;
            addLog(room, `⚫ نفّذ ${current.name} صفقة الظل وبادل كامل رصيد البنك مع ${target.name}!`);
          }
        } else if (card.actionType === 'NIGHT_RAID') {
          const target = room.players.find((p) => p.id === data.targetPlayerId && p.id !== current.id);
          if (!target) {
            socket.emit('action:error', { message: 'اختر الخصم المستهدف لغارة الليل' });
            return;
          }
          if (target.hand.length === 0) {
            socket.emit('action:error', { message: 'يد هذا الخصم فارغة' });
            return;
          }
          const [actionCard] = current.hand.splice(cardIndex, 1);
          if (!actionCard) return;
          room.discardPile.push(actionCard);
          room.actionsRemaining--;
          if (!tryBlockWithJustSayNo(room, target, current, 'غارة الليل')) {
            const randIdx = Math.floor(Math.random() * target.hand.length);
            const [stolenHandCard] = target.hand.splice(randIdx, 1);
            if (stolenHandCard) {
              current.hand.push(stolenHandCard);
              addLog(room, `⚫ شنّ ${current.name} غارة الليل وسحب ورقة من يد ${target.name}!`);
            }
          }
        } else if (card.actionType === 'LOCK_BREAKER') {
          const target = room.players.find((p) => p.id === data.targetPlayerId && p.id !== current.id);
          if (!target) {
            socket.emit('action:error', { message: 'اختر الخصم المستهدف لكسر قفل مجموعته' });
            return;
          }
          const completeColor = findFirstCompleteSetColor(target);
          if (!completeColor) {
            socket.emit('action:error', { message: 'هذا الخصم لا يملك أي مجموعة عقارية مكتملة' });
            return;
          }
          const [actionCard] = current.hand.splice(cardIndex, 1);
          if (!actionCard) return;
          room.discardPile.push(actionCard);
          room.actionsRemaining--;
          if (!tryBlockWithJustSayNo(room, target, current, 'كسر القفل')) {
            target.lockedColors = target.lockedColors.filter((c) => c !== completeColor);
            const stolenSet = target.properties[completeColor] || [];
            delete target.properties[completeColor];
            if (!current.properties[completeColor]) current.properties[completeColor] = [];
            current.properties[completeColor]!.push(...stolenSet);
            addLog(
              room,
              `⚫ كسر ${current.name} قفل مجموعة (${completeColor}) لدى ${target.name} وسرقها بالكامل!`
            );
            checkWinner(room, current);
          }
        } else if (card.actionType === 'RENT') {
          const rentDue = calculateRentAmount(current.properties, current.rentMultiplier);
          if (rentDue <= 0) {
            socket.emit('action:error', { message: 'يجب أن تملك عقاراً واحداً على الأقل لطلب الإيجار' });
            return;
          }
          const target = room.players.find((p) => p.id === data.targetPlayerId && p.id !== current.id);
          if (!target) {
            socket.emit('action:error', { message: 'اختر الخصم المستهدف لتحصيل الإيجار' });
            return;
          }
          if (target.rentBlackout) {
            socket.emit('action:error', { message: `${target.name} محمي بحظر الإيجار حالياً` });
            return;
          }

          const [actionCard] = current.hand.splice(cardIndex, 1);
          if (!actionCard) return;
          room.discardPile.push(actionCard);
          room.actionsRemaining--;
          current.rentMultiplier = 1;

          if (!tryBlockWithJustSayNo(room, target, current, `إيجار ${rentDue}M`)) {
            const paid = collectMoneyFromPlayer(room, target, current, rentDue);
            addLog(room, `🏢 حصّل ${current.name} إيجاراً بقيمة ${paid}M (من أصل ${rentDue}M) من ${target.name}`);
          }
        } else if (card.actionType === 'DEAL_BREAKER') {
          const target = room.players.find((p) => p.id === data.targetPlayerId && p.id !== current.id);
          if (!target) {
            socket.emit('action:error', { message: 'اختر الخصم المستهدف لسرقة مجموعته الكاملة' });
            return;
          }

          const completeColor = findFirstUnlockedCompleteSetColor(target);
          if (!completeColor) {
            socket.emit('action:error', {
              message: 'لا توجد مجموعة مكتملة غير مقفلة لدى هذا الخصم (المجموعات المقفلة تحتاج كسر القفل)',
            });
            return;
          }

          const [actionCard] = current.hand.splice(cardIndex, 1);
          if (!actionCard) return;
          room.discardPile.push(actionCard);
          room.actionsRemaining--;

          if (!tryBlockWithJustSayNo(room, target, current, 'صفقة قاضية')) {
            const stolenSet = target.properties[completeColor] || [];
            delete target.properties[completeColor];
            if (!current.properties[completeColor]) current.properties[completeColor] = [];
            current.properties[completeColor]!.push(...stolenSet);
            addLog(room, `💥 نفّذ ${current.name} صفقة قاضية وسرق مجموعة (${completeColor}) كاملة من ${target.name}!`);
            checkWinner(room, current);
          }
        } else if (card.actionType === 'FORCED_DEAL') {
          const target = room.players.find((p) => p.id === data.targetPlayerId && p.id !== current.id);
          if (!target) {
            socket.emit('action:error', { message: 'اختر الخصم المستهدف للمبادلة معه' });
            return;
          }

          const myProp = findFirstUnlockedIncompleteProperty(current);
          if (!myProp) {
            socket.emit('action:error', { message: 'تحتاج إلى عقار غير مكتمل وغير مقفل لديك للمبادلة' });
            return;
          }

          const targetProp = findFirstUnlockedIncompleteProperty(target);
          if (!targetProp) {
            socket.emit('action:error', { message: 'الخصم لا يملك عقاراً غير مكتمل وغير مقفل للمبادلة' });
            return;
          }

          const myList = current.properties[myProp.color];
          const targetList = target.properties[targetProp.color];
          if (!myList || !targetList) return;

          const [myCard] = myList.splice(myProp.index, 1);
          const [targetCard] = targetList.splice(targetProp.index, 1);
          if (!myCard || !targetCard) return;

          const [actionCard] = current.hand.splice(cardIndex, 1);
          if (!actionCard) return;
          room.discardPile.push(actionCard);
          room.actionsRemaining--;

          if (tryBlockWithJustSayNo(room, target, current, 'صفقة قسرية')) {
            myList.splice(myProp.index, 0, myCard);
            targetList.splice(targetProp.index, 0, targetCard);
          } else {
            if (myList.length === 0) delete current.properties[myProp.color];
            if (targetList.length === 0) delete target.properties[targetProp.color];

            if (!current.properties[targetProp.color]) current.properties[targetProp.color] = [];
            current.properties[targetProp.color]!.push(targetCard);

            if (!target.properties[myProp.color]) target.properties[myProp.color] = [];
            target.properties[myProp.color]!.push(myCard);

            addLog(
              room,
              `🔄 نفّذ ${current.name} صفقة قسرية مع ${target.name}: أخذ (${targetCard.title}) وأعطاه (${myCard.title})`
            );
            checkWinner(room, current) || checkWinner(room, target);
          }
        } else if (card.actionType === 'BIRTHDAY') {
          const [actionCard] = current.hand.splice(cardIndex, 1);
          if (!actionCard) return;
          room.discardPile.push(actionCard);
          room.actionsRemaining--;
          addLog(room, `🎉 احتفل ${current.name} بعيد ميلاده وطلب 2M من كل لاعب!`);

          for (const other of room.players) {
            if (other.id === current.id) continue;
            if (other.rentBlackout) {
              addLog(room, `🚫 ${other.name} محمي بحظر الإيجار ولا يدفع لـ ${current.name}`);
              continue;
            }
            if (tryBlockWithJustSayNo(room, other, current, 'عيد ميلادي')) continue;
            const paid = collectMoneyFromPlayer(room, other, current, 2);
            addLog(room, `دفع ${other.name} مبلغ ${paid}M لـ ${current.name}`);
          }
        } else if (card.actionType === 'DEBT_COLLECTOR') {
          const target = room.players.find((p) => p.id === data.targetPlayerId && p.id !== current.id);
          if (!target) {
            socket.emit('action:error', { message: 'اختر لاعباً مستهدفاً أولاً' });
            return;
          }
          if (target.rentBlackout) {
            socket.emit('action:error', { message: `${target.name} محمي بحظر الإيجار حالياً` });
            return;
          }

          const [actionCard] = current.hand.splice(cardIndex, 1);
          if (!actionCard) return;
          room.discardPile.push(actionCard);
          room.actionsRemaining--;

          if (!tryBlockWithJustSayNo(room, target, current, 'حصار مالي')) {
            const paid = collectMoneyFromPlayer(room, target, current, 5);
            addLog(room, `حصّل ${current.name} مبلغ ${paid}M من ${target.name}`);
          }
        } else if (card.actionType === 'SLY_DEAL') {
          const target = room.players.find((p) => p.id === data.targetPlayerId && p.id !== current.id);
          if (!target) {
            socket.emit('action:error', { message: 'اختر لاعباً مستهدفاً لسرقة عقار منه' });
            return;
          }

          const stolen = findFirstUnlockedIncompleteProperty(target);
          if (!stolen) {
            socket.emit('action:error', { message: 'لا يوجد عقار غير مكتمل وغير مقفل لدى هذا اللاعب' });
            return;
          }

          const targetList = target.properties[stolen.color];
          if (!targetList) return;
          const [stolenCard] = targetList.splice(stolen.index, 1);
          if (!stolenCard) return;

          const [actionCard] = current.hand.splice(cardIndex, 1);
          if (!actionCard) return;
          room.discardPile.push(actionCard);
          room.actionsRemaining--;

          if (tryBlockWithJustSayNo(room, target, current, 'صفقة ذكية')) {
            targetList.splice(stolen.index, 0, stolenCard);
          } else {
            if (targetList.length === 0) delete target.properties[stolen.color];
            if (!current.properties[stolen.color]) current.properties[stolen.color] = [];
            current.properties[stolen.color]!.push(stolenCard);
            addLog(room, `🕵️ سرق ${current.name} (${stolenCard.title}) من ${target.name}!`);
            checkWinner(room, current);
          }
        } else {
          socket.emit('action:error', { message: 'هذا الكرت يُستخدم تلقائياً للدفاع عند الهجوم' });
          return;
        }
      }

      advanceIfTurnFinished(room, current);
      syncRoom(room);
    }
  );

  socket.on('turn:discard', (data: { roomId?: string; token?: string; cardId?: string } = {}) => {
    const room = rooms.get((data.roomId || '').trim().toUpperCase());
    if (!room || !room.started || room.winnerId) return;

    const current = room.players[room.currentTurnIndex];
    if (!current || current.token !== data.token) return;

    const idx = current.hand.findIndex((c) => c.id === data.cardId);
    if (idx === -1) return;

    const [discarded] = current.hand.splice(idx, 1);
    if (!discarded) return;
    room.discardPile.push(discarded);
    addLog(room, `تخلص ${current.name} من (${discarded.title})`);

    if (current.hand.length <= 7 && room.mustDiscard) {
      startNextTurn(room);
    }

    syncRoom(room);
  });

  socket.on('turn:pass', (data: { roomId?: string; token?: string } = {}) => {
    const room = rooms.get((data.roomId || '').trim().toUpperCase());
    if (!room || !room.started || room.winnerId || room.players.length === 0) return;

    const current = room.players[room.currentTurnIndex];
    if (!current || current.token !== data.token) return;

    if (current.hand.length > 7) {
      room.mustDiscard = true;
      socket.emit('action:error', {
        message: `لديك ${current.hand.length} كروت! تخلص من الزائد حتى يصبح معك 7 كروت أو أقل`,
      });
      syncRoom(room);
      return;
    }

    startNextTurn(room);
    syncRoom(room);
  });

  socket.on('disconnect', () => {
    for (const room of rooms.values()) {
      const p = room.players.find((pl) => pl.socketId === socket.id);
      if (p) {
        p.isConnected = false;
        syncRoom(room);
      }
    }
  });
});

const PORT = Number(process.env.PORT) || 4000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server is running on port ${PORT}`);
});