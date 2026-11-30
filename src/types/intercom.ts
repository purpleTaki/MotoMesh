export interface RiderInfo {
  peerId: string;
  name: string;
  isHost: boolean;
  isMuted: boolean;
  joinedAt: number;
}

export type PeerRouteType =
  | 'local-lan'
  | 'stun-p2p'
  | 'relay'
  | 'connecting'
  | 'disconnected';

export interface PeerTelemetry {
  level: number;
  speaking: boolean;
  routeType: PeerRouteType;
  iceState: RTCIceConnectionState | 'new';
}

export interface AudioDspSettings {
  highPassHz: number;
  gateThreshold: number;
  compressorEnabled: boolean;
}

export type MicStatus = 'pending' | 'ready' | 'denied' | 'unavailable';

export type LobbyScreenMode = 'home' | 'join' | 'lobby';

export interface MusicTrack {
  id: string;
  name: string;
  url: string;
  duration: number;
}

export interface MusicPlayerState {
  tracks: MusicTrack[];
  currentIndex: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  shareWithLobby: boolean;
  isDucked: boolean;
}

export type DataMessage =
  | { type: 'roster'; riders: RiderInfo[] }
  | { type: 'rider-hello'; name: string; isMuted: boolean }
  | { type: 'rider-mute'; peerId: string; isMuted: boolean }
  | { type: 'ice-offer'; fromPeerId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'ice-answer'; fromPeerId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'ice-candidate'; fromPeerId: string; candidate: RTCIceCandidateInit }
  | { type: 'lobby-full'; message: string }
  | { type: 'ping'; ts: number }
  | { type: 'pong'; ts: number };
