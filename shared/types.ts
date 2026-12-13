export type TurnPhase =
  | 'WAITING_FOR_PLAYERS'
  | 'DRAW_PHASE'
  | 'ACTION_PHASE'
  | 'REACTION_PHASE'
  | 'DISCARD_PHASE'
  | 'GAME_OVER';

export type CardKind = 'MONEY' | 'PROPERTY' | 'ACTION';

export interface Card {
  id: string;
  title: string;
  kind: CardKind;
  value: number;          // قيمة الكرت في البنك أو الدفع
  color?: string;         // لون المجموعة (للعقارات أو الكروت الملونة)
  actionType?: string;    // نوع الأكشن (نحدده لاحقاً عندما نصل للكروت)
}

export interface PlayerPublicState {
  id: string;
  name: string;
  isConnected: boolean;
  handCount: number;
  bank: Card[];
  properties: Record<string, Card[]>;
  completedSetsCount: number;
}

export interface PendingReaction {
  type: 'DEFENSE_OR_ACCEPT' | 'SELECT_PAYMENT';
  targetPlayerId: string;
  sourcePlayerId: string;
  amountDue?: number;
  expiresAt: number;
}

export interface GameLogEntry {
  id: string;
  text: string;
  timestamp: number;
}

export interface ClientGameState {
  roomId: string;
  phase: TurnPhase;
  myHand: Card[];
  players: PlayerPublicState[];
  currentTurnPlayerId: string;
  actionsRemaining: number;
  turnExpiresAt: number;
  deckCount: number;
  discardTop?: Card;
  pendingReaction?: PendingReaction;
  logs: GameLogEntry[];
  winnerId?: string;
}