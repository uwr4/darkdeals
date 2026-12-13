export const SOCKET_EVENTS = {
  // أحداث من اللاعب إلى السيرفر
  ROOM_CREATE: 'room:create',
  ROOM_JOIN: 'room:join',
  GAME_START: 'game:start',
  TURN_PLAY_CARD: 'turn:play_card',
  TURN_PASS: 'turn:pass',
  REACTION_RESPOND: 'reaction:respond',

  // أحداث من السيرفر إلى اللاعب
  ROOM_CREATED: 'room:created',
  STATE_SYNC: 'state:sync',
  ACTION_ERROR: 'action:error',
} as const;