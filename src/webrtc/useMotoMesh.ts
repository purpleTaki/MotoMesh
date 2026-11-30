import { useCallback, useEffect, useRef, useState } from 'react';
import Peer, { DataConnection, MediaConnection } from 'peerjs';
import { WindFilterPipeline, MicMeterReading } from '../audio/windFilterPipeline';
import {
  AudioDspSettings,
  DataMessage,
  MicStatus,
  PeerRouteType,
  PeerTelemetry,
  RiderInfo,
} from '../types/intercom';

const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_RIDERS = 4;

const PEER_ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 4,
  iceTransportPolicy: 'all',
};

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export function parseRoomCode(raw: string): string | null {
  const cleaned = raw
    .toUpperCase()
    .replace(/^RIDE[-\s]?/, '')
    .replace(/[^A-Z0-9]/g, '');
  if (cleaned.length !== 4) return null;
  return cleaned;
}

function toHostPeerId(code: string): string {
  return `motomesh-ride-${code}`;
}

function generateRiderPeerId(): string {
  const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `motomesh-r-${suffix}`;
}

export interface UseMotoMeshReturn {
  roomCode: string | null;
  myPeerId: string | null;
  isHost: boolean;
  riders: RiderInfo[];
  remoteStreams: Record<string, MediaStream>;
  telemetry: Record<string, PeerTelemetry>;
  isMuted: boolean;
  chimesMuted: boolean;
  micStatus: MicStatus;
  micMeter: MicMeterReading;
  dspSettings: AudioDspSettings;
  connectionState: 'idle' | 'initializing' | 'connected' | 'reconnecting' | 'error';
  errorMessage: string | null;
  statusNote: string | null;
  audioResyncNonce: number;
  createLobby: (riderName: string) => Promise<void>;
  joinLobby: (rawCode: string, riderName: string) => Promise<void>;
  leaveRide: () => void;
  toggleMute: () => void;
  toggleChimesMuted: () => void;
  updateDspSettings: (next: Partial<AudioDspSettings>) => void;
  resyncLocalAudio: () => Promise<void>;
  retryMicrophone: () => Promise<void>;
  clearError: () => void;
  attachMusicElement: (el: HTMLAudioElement) => void;
  setMusicVolume: (volume: number) => void;
  setShareMusicWithLobby: (share: boolean) => void;
}

export function useMotoMesh(): UseMotoMeshReturn {
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [myPeerId, setMyPeerId] = useState<string | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [riders, setRiders] = useState<RiderInfo[]>([]);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [telemetry, setTelemetry] = useState<Record<string, PeerTelemetry>>({});
  const [isMuted, setIsMuted] = useState(false);
  const [chimesMuted, setChimesMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem('motomesh_chimes_muted') === '1';
    } catch {
      return false;
    }
  });
  const [micStatus, setMicStatus] = useState<MicStatus>('pending');
  const [micMeter, setMicMeter] = useState<MicMeterReading>({
    rawLevel: 0,
    gateOpen: false,
    outputLevel: 0,
    musicDucked: false,
  });
  const [dspSettings, setDspSettings] = useState<AudioDspSettings>({
    highPassHz: 135,
    gateThreshold: 16,
    compressorEnabled: true,
  });
  const [connectionState, setConnectionState] = useState<
    'idle' | 'initializing' | 'connected' | 'reconnecting' | 'error'
  >('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [audioResyncNonce, setAudioResyncNonce] = useState(0);

  const peerRef = useRef<Peer | null>(null);
  const pipelineRef = useRef<WindFilterPipeline | null>(null);
  const processedStreamRef = useRef<MediaStream | null>(null);
  const dataConnsRef = useRef<Map<string, DataConnection>>(new Map());
  const mediaConnsRef = useRef<Map<string, MediaConnection>>(new Map());
  const remoteAnalysersRef = useRef<
    Map<string, { getLevel: () => number; cleanup: () => void }>
  >(new Map());
  const ridersRef = useRef<RiderInfo[]>([]);
  const isHostRef = useRef(false);
  const myPeerIdRef = useRef<string | null>(null);
  const myNameRef = useRef<string>('Rider');
  const isMutedRef = useRef(false);
  const micMeterRef = useRef<MicMeterReading>({
    rawLevel: 0,
    gateOpen: false,
    outputLevel: 0,
    musicDucked: false,
  });
  const routeCacheRef = useRef<
    Map<string, { routeType: PeerRouteType; iceState: RTCIceConnectionState | 'new' }>
  >(new Map());
  const iceRestartTimersRef = useRef<Map<string, number>>(new Map());
  const knownRemotePeersRef = useRef<Set<string>>(new Set());
  const hasInitialRosterRef = useRef(false);
  const outOfRangeNotifiedRef = useRef<Set<string>>(new Set());
  const chimesMutedRef = useRef(chimesMuted);
  chimesMutedRef.current = chimesMuted;

  const updateRidersState = useCallback((next: RiderInfo[]) => {
    const myId = myPeerIdRef.current;
    const nextRemoteIds = new Set(
      next.filter((r) => r.peerId !== myId).map((r) => r.peerId)
    );

    if (next.length > 0) {
      if (!hasInitialRosterRef.current) {
        hasInitialRosterRef.current = true;
        knownRemotePeersRef.current = nextRemoteIds;
      } else {
        let joined = false;
        let left = false;

        nextRemoteIds.forEach((pid) => {
          if (!knownRemotePeersRef.current.has(pid)) {
            joined = true;
            outOfRangeNotifiedRef.current.delete(pid);
          }
        });

        knownRemotePeersRef.current.forEach((pid) => {
          if (!nextRemoteIds.has(pid)) {
            if (!outOfRangeNotifiedRef.current.has(pid)) {
              left = true;
            }
            outOfRangeNotifiedRef.current.delete(pid);
          }
        });

        knownRemotePeersRef.current = nextRemoteIds;

        if (joined) {
          pipelineRef.current?.playCue('joined');
        } else if (left) {
          pipelineRef.current?.playCue('left');
        }
      }
    }

    ridersRef.current = next;
    setRiders(next);
  }, []);

  const broadcastToAllData = useCallback((msg: DataMessage, excludePeerId?: string) => {
    dataConnsRef.current.forEach((conn, pid) => {
      if (pid !== excludePeerId && conn.open) {
        try {
          conn.send(msg);
        } catch {
          // Ignore transient send error during network transition
        }
      }
    });
  }, []);

  const cleanupPeerConnectionMaps = useCallback(() => {
    iceRestartTimersRef.current.forEach((t) => window.clearTimeout(t));
    iceRestartTimersRef.current.clear();

    dataConnsRef.current.forEach((conn) => {
      try {
        conn.close();
      } catch {
        // ignore
      }
    });
    dataConnsRef.current.clear();

    mediaConnsRef.current.forEach((call) => {
      try {
        call.close();
      } catch {
        // ignore
      }
    });
    mediaConnsRef.current.clear();

    remoteAnalysersRef.current.forEach((entry) => entry.cleanup());
    remoteAnalysersRef.current.clear();
    routeCacheRef.current.clear();

    setRemoteStreams({});
    setTelemetry({});
  }, []);

  const leaveRide = useCallback(() => {
    cleanupPeerConnectionMaps();
    if (peerRef.current) {
      try {
        peerRef.current.destroy();
      } catch {
        // ignore
      }
      peerRef.current = null;
    }
    if (pipelineRef.current) {
      pipelineRef.current.dispose();
      pipelineRef.current = null;
    }
    processedStreamRef.current = null;
    myPeerIdRef.current = null;
    isHostRef.current = false;
    knownRemotePeersRef.current.clear();
    hasInitialRosterRef.current = false;
    outOfRangeNotifiedRef.current.clear();
    setMyPeerId(null);
    setRoomCode(null);
    setIsHost(false);
    updateRidersState([]);
    setConnectionState('idle');
    setMicStatus('pending');
    setIsMuted(false);
    isMutedRef.current = false;
    setStatusNote(null);
  }, [cleanupPeerConnectionMaps, updateRidersState]);

  const bindRemoteStreamForPeer = useCallback(
    (remotePeerId: string, stream: MediaStream) => {
      setRemoteStreams((prev) => ({ ...prev, [remotePeerId]: stream }));

      const oldAnalyser = remoteAnalysersRef.current.get(remotePeerId);
      oldAnalyser?.cleanup();

      if (pipelineRef.current) {
        const analyser = pipelineRef.current.createRemoteAnalyser(stream);
        remoteAnalysersRef.current.set(remotePeerId, analyser);
      }
    },
    []
  );

  const refreshRemoteAudioFromReceivers = useCallback(
    (targetPeerId?: string) => {
      const entries = targetPeerId
        ? ([
            [targetPeerId, mediaConnsRef.current.get(targetPeerId)],
          ] as Array<[string, MediaConnection | undefined]>)
        : Array.from(mediaConnsRef.current.entries());

      for (const [remotePeerId, call] of entries) {
        if (!call) continue;
        const pc = call.peerConnection;
        const receiverTracks =
          pc
            ?.getReceivers()
            .map((r) => r.track)
            .filter((t): t is MediaStreamTrack => Boolean(t && t.kind === 'audio')) ?? [];

        if (receiverTracks.length > 0) {
          const freshStream = new MediaStream(receiverTracks);
          bindRemoteStreamForPeer(remotePeerId, freshStream);
        } else if (call.remoteStream) {
          bindRemoteStreamForPeer(remotePeerId, call.remoteStream);
        }
      }

      setAudioResyncNonce((n) => n + 1);
    },
    [bindRemoteStreamForPeer]
  );

  const attachMediaConnectionHandlersRef = useRef<
    ((call: MediaConnection) => void) | null
  >(null);

  const performIceRestartForPeer = useCallback(async (remotePeerId: string) => {
    const mediaConn = mediaConnsRef.current.get(remotePeerId);
    const dataConn = dataConnsRef.current.get(remotePeerId);
    const pc = mediaConn?.peerConnection;
    const myId = myPeerIdRef.current;

    if (!pc || !myId) return;

    const isStalled =
      pc.iceConnectionState === 'failed' ||
      pc.iceConnectionState === 'closed' ||
      pc.connectionState === 'failed' ||
      pc.connectionState === 'closed' ||
      pc.signalingState === 'closed';

    if (
      isStalled &&
      peerRef.current &&
      !peerRef.current.disconnected &&
      !peerRef.current.destroyed &&
      processedStreamRef.current
    ) {
      try {
        mediaConn?.close();
      } catch {
        // ignore
      }
      try {
        const freshCall = peerRef.current.call(
          remotePeerId,
          processedStreamRef.current
        );
        if (freshCall) {
          attachMediaConnectionHandlersRef.current?.(freshCall);
        }
      } catch {
        // Ignore if signaling unreachable
      }
      return;
    }

    try {
      if (typeof pc.restartIce === 'function') {
        pc.restartIce();
      }
      const offer = await pc.createOffer({ iceRestart: true });
      await pc.setLocalDescription(offer);

      if (dataConn && dataConn.open && pc.localDescription) {
        dataConn.send({
          type: 'ice-offer',
          fromPeerId: myId,
          sdp: pc.localDescription.toJSON
            ? pc.localDescription.toJSON()
            : { type: pc.localDescription.type, sdp: pc.localDescription.sdp },
        } satisfies DataMessage);
      }
    } catch {
      // Fallback: if PeerJS signaling is still up and call dropped, re-call
      if (
        peerRef.current &&
        !peerRef.current.disconnected &&
        !peerRef.current.destroyed &&
        processedStreamRef.current
      ) {
        try {
          const freshCall = peerRef.current.call(
            remotePeerId,
            processedStreamRef.current
          );
          if (freshCall) {
            attachMediaConnectionHandlersRef.current?.(freshCall);
          }
        } catch {
          // Ignore if signaling unreachable offline
        }
      }
    }
  }, []);

  const attachMediaConnectionHandlers = useCallback(
    (call: MediaConnection) => {
      const remotePeerId = call.peer;
      const existing = mediaConnsRef.current.get(remotePeerId);
      if (existing && existing !== call) {
        try {
          existing.close();
        } catch {
          // ignore
        }
      }
      mediaConnsRef.current.set(remotePeerId, call);

      call.on('stream', (stream: MediaStream) => {
        bindRemoteStreamForPeer(remotePeerId, stream);
        setAudioResyncNonce((n) => n + 1);
      });

      call.on('close', () => {
        if (mediaConnsRef.current.get(remotePeerId) === call) {
          mediaConnsRef.current.delete(remotePeerId);
        }
        remoteAnalysersRef.current.get(remotePeerId)?.cleanup();
        remoteAnalysersRef.current.delete(remotePeerId);
        setRemoteStreams((prev) => {
          const next = { ...prev };
          delete next[remotePeerId];
          return next;
        });
      });

      const pc = call.peerConnection;
      if (pc) {
        pc.ontrack = (event) => {
          if (event.track && event.track.kind === 'audio') {
            const stream = event.streams?.[0] ?? new MediaStream([event.track]);
            bindRemoteStreamForPeer(remotePeerId, stream);
            setAudioResyncNonce((n) => n + 1);
          }
        };

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            const dataConn = dataConnsRef.current.get(remotePeerId);
            const myId = myPeerIdRef.current;
            if (dataConn && dataConn.open && myId) {
              try {
                dataConn.send({
                  type: 'ice-candidate',
                  fromPeerId: myId,
                  candidate: event.candidate.toJSON(),
                } satisfies DataMessage);
              } catch {
                // ignore
              }
            }
          }
        };

        pc.oniceconnectionstatechange = () => {
          const state = pc.iceConnectionState;
          const prev = routeCacheRef.current.get(remotePeerId);
          routeCacheRef.current.set(remotePeerId, {
            routeType:
              state === 'failed' || state === 'closed'
                ? 'disconnected'
                : state === 'checking' || state === 'new'
                  ? 'connecting'
                  : prev?.routeType ?? 'connecting',
            iceState: state,
          });

          if (state === 'disconnected') {
            const existingTimer = iceRestartTimersRef.current.get(remotePeerId);
            if (existingTimer) window.clearTimeout(existingTimer);
            const timer = window.setTimeout(() => {
              if (pc.iceConnectionState === 'disconnected') {
                performIceRestartForPeer(remotePeerId);
              }
            }, 1500);
            iceRestartTimersRef.current.set(remotePeerId, timer);
          } else if (state === 'failed') {
            if (!outOfRangeNotifiedRef.current.has(remotePeerId)) {
              outOfRangeNotifiedRef.current.add(remotePeerId);
              pipelineRef.current?.playCue('left');
            }
          } else if (state === 'connected' || state === 'completed') {
            outOfRangeNotifiedRef.current.delete(remotePeerId);
            const existingTimer = iceRestartTimersRef.current.get(remotePeerId);
            if (existingTimer) {
              window.clearTimeout(existingTimer);
              iceRestartTimersRef.current.delete(remotePeerId);
            }
            // Re-attach inbound audio tracks and resume playback after ICE recovery
            refreshRemoteAudioFromReceivers(remotePeerId);
          }
        };
      }
    },
    [bindRemoteStreamForPeer, performIceRestartForPeer, refreshRemoteAudioFromReceivers]
  );

  attachMediaConnectionHandlersRef.current = attachMediaConnectionHandlers;

  const ensureMeshCallsForRoster = useCallback(
    (roster: RiderInfo[]) => {
      const peer = peerRef.current;
      const myId = myPeerIdRef.current;
      const stream = processedStreamRef.current;
      if (!peer || !myId || !stream) return;

      for (const rider of roster) {
        if (rider.peerId === myId) continue;

        // Deterministic initiator rule avoids duplicate parallel calls
        if (myId < rider.peerId) {
          if (!mediaConnsRef.current.has(rider.peerId)) {
            try {
              const call = peer.call(rider.peerId, stream);
              if (call) {
                attachMediaConnectionHandlers(call);
              }
            } catch {
              // ignore
            }
          }
        }
      }
    },
    [attachMediaConnectionHandlers]
  );

  const attachDataConnectionHandlers = useCallback(
    (conn: DataConnection) => {
      const remotePeerId = conn.peer;
      dataConnsRef.current.set(remotePeerId, conn);

      conn.on('open', () => {
        if (!isHostRef.current) {
          conn.send({
            type: 'rider-hello',
            name: myNameRef.current,
            isMuted: isMutedRef.current,
          } satisfies DataMessage);
        } else {
          // Host welcomes rider if space available
          const alreadyIn = ridersRef.current.some((r) => r.peerId === remotePeerId);
          if (!alreadyIn && ridersRef.current.length >= MAX_RIDERS) {
            conn.send({
              type: 'lobby-full',
              message: `Lobby is full (${MAX_RIDERS}/${MAX_RIDERS} riders).`,
            } satisfies DataMessage);
            window.setTimeout(() => conn.close(), 150);
            return;
          }

          const metaName =
            typeof (conn.metadata as { name?: string } | undefined)?.name === 'string'
              ? (conn.metadata as { name: string }).name.trim() || 'Rider'
              : 'Rider';
          const metaMuted = Boolean(
            (conn.metadata as { isMuted?: boolean } | undefined)?.isMuted
          );

          if (!alreadyIn) {
            const nextRoster: RiderInfo[] = [
              ...ridersRef.current,
              {
                peerId: remotePeerId,
                name: metaName,
                isHost: false,
                isMuted: metaMuted,
                joinedAt: Date.now(),
              },
            ];
            updateRidersState(nextRoster);
            broadcastToAllData({ type: 'roster', riders: nextRoster });
            ensureMeshCallsForRoster(nextRoster);
          } else {
            conn.send({ type: 'roster', riders: ridersRef.current } satisfies DataMessage);
          }
        }
      });

      conn.on('data', async (rawData: unknown) => {
        const msg = rawData as DataMessage;
        if (!msg || typeof msg !== 'object' || !('type' in msg)) return;

        switch (msg.type) {
          case 'lobby-full': {
            setErrorMessage(msg.message);
            setConnectionState('error');
            leaveRide();
            break;
          }
          case 'rider-hello': {
            if (!isHostRef.current) break;
            const cleanName = msg.name.trim() || 'Rider';
            const existing = ridersRef.current.find((r) => r.peerId === remotePeerId);
            let nextRoster: RiderInfo[];
            if (existing) {
              nextRoster = ridersRef.current.map((r) =>
                r.peerId === remotePeerId
                  ? { ...r, name: cleanName, isMuted: msg.isMuted }
                  : r
              );
            } else {
              if (ridersRef.current.length >= MAX_RIDERS) {
                conn.send({
                  type: 'lobby-full',
                  message: `Lobby is full (${MAX_RIDERS}/${MAX_RIDERS} riders).`,
                } satisfies DataMessage);
                window.setTimeout(() => conn.close(), 150);
                return;
              }
              nextRoster = [
                ...ridersRef.current,
                {
                  peerId: remotePeerId,
                  name: cleanName,
                  isHost: false,
                  isMuted: msg.isMuted,
                  joinedAt: Date.now(),
                },
              ];
            }
            updateRidersState(nextRoster);
            broadcastToAllData({ type: 'roster', riders: nextRoster });
            ensureMeshCallsForRoster(nextRoster);
            break;
          }
          case 'roster': {
            if (!isHostRef.current) {
              updateRidersState(msg.riders);
              ensureMeshCallsForRoster(msg.riders);
              // Ensure we also open direct DataConnections to sibling riders for offline ICE restart signaling
              const peer = peerRef.current;
              const myId = myPeerIdRef.current;
              if (peer && myId) {
                for (const r of msg.riders) {
                  if (
                    r.peerId !== myId &&
                    myId < r.peerId &&
                    !dataConnsRef.current.has(r.peerId)
                  ) {
                    try {
                      const siblingConn = peer.connect(r.peerId, { reliable: true });
                      attachDataConnectionHandlers(siblingConn);
                    } catch {
                      // ignore
                    }
                  }
                }
              }
            }
            break;
          }
          case 'rider-mute': {
            const nextRoster = ridersRef.current.map((r) =>
              r.peerId === msg.peerId ? { ...r, isMuted: msg.isMuted } : r
            );
            updateRidersState(nextRoster);
            if (isHostRef.current) {
              broadcastToAllData(msg, remotePeerId);
            }
            break;
          }
          case 'ice-offer': {
            const mediaConn = mediaConnsRef.current.get(msg.fromPeerId);
            const pc = mediaConn?.peerConnection;
            const myId = myPeerIdRef.current;
            if (!pc || !myId) break;
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              if (conn.open && pc.localDescription) {
                conn.send({
                  type: 'ice-answer',
                  fromPeerId: myId,
                  sdp: pc.localDescription.toJSON
                    ? pc.localDescription.toJSON()
                    : {
                        type: pc.localDescription.type,
                        sdp: pc.localDescription.sdp,
                      },
                } satisfies DataMessage);
              }
            } catch {
              // ignore race
            }
            break;
          }
          case 'ice-answer': {
            const mediaConn = mediaConnsRef.current.get(msg.fromPeerId);
            const pc = mediaConn?.peerConnection;
            if (!pc) break;
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            } catch {
              // ignore race
            }
            break;
          }
          case 'ice-candidate': {
            const mediaConn = mediaConnsRef.current.get(msg.fromPeerId);
            const pc = mediaConn?.peerConnection;
            if (!pc) break;
            try {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
            } catch {
              // ignore stale candidate
            }
            break;
          }
          case 'ping': {
            if (conn.open) {
              conn.send({ type: 'pong', ts: msg.ts } satisfies DataMessage);
            }
            break;
          }
          case 'pong':
            break;
        }
      });

      conn.on('close', () => {
        if (dataConnsRef.current.get(remotePeerId) === conn) {
          dataConnsRef.current.delete(remotePeerId);
        }
        if (isHostRef.current) {
          const nextRoster = ridersRef.current.filter((r) => r.peerId !== remotePeerId);
          if (nextRoster.length !== ridersRef.current.length) {
            updateRidersState(nextRoster);
            broadcastToAllData({ type: 'roster', riders: nextRoster });
          }
        }
      });
    },
    [
      broadcastToAllData,
      ensureMeshCallsForRoster,
      leaveRide,
      updateRidersState,
    ]
  );

  const initializeAudioPipeline = useCallback(async (): Promise<MediaStream> => {
    if (!pipelineRef.current) {
      pipelineRef.current = new WindFilterPipeline();
    }
    pipelineRef.current.setChimesMuted(chimesMutedRef.current);
    pipelineRef.current.setOnMeterUpdate((reading) => {
      micMeterRef.current = reading;
      setMicMeter(reading);
    });
    const { stream, micStatus: status } = await pipelineRef.current.initialize(dspSettings);
    processedStreamRef.current = stream;
    setMicStatus(status);
    return stream;
  }, [dspSettings]);

  const setupPeerInstance = useCallback(
    (peerId: string): Peer => {
      const peer = new Peer(peerId, {
        debug: 0,
        config: PEER_ICE_CONFIG,
      });

      peer.on('connection', (conn) => {
        attachDataConnectionHandlers(conn);
      });

      peer.on('call', (call) => {
        const stream = processedStreamRef.current;
        if (stream) {
          call.answer(stream);
        } else {
          call.answer();
        }
        attachMediaConnectionHandlers(call);
      });

      peer.on('disconnected', () => {
        // Expected when riders turn off mobile data for offline hotspot operation!
        // Active WebRTC MediaConnections continue streaming directly over local Wi-Fi.
        setStatusNote('Signaling offline — local WebRTC audio remains active.');
      });

      return peer;
    },
    [attachDataConnectionHandlers, attachMediaConnectionHandlers]
  );

  const createLobby = useCallback(
    async (riderName: string) => {
      leaveRide();
      setErrorMessage(null);
      setConnectionState('initializing');

      const cleanName = riderName.trim() || 'Lead Rider';
      myNameRef.current = cleanName;
      isHostRef.current = true;
      setIsHost(true);

      await initializeAudioPipeline();

      const attemptCreate = (attemptsLeft: number) => {
        const code = generateRoomCode();
        const hostId = toHostPeerId(code);
        const peer = setupPeerInstance(hostId);
        peerRef.current = peer;

        peer.on('open', (id) => {
          myPeerIdRef.current = id;
          setMyPeerId(id);
          setRoomCode(code);
          setConnectionState('connected');
          updateRidersState([
            {
              peerId: id,
              name: cleanName,
              isHost: true,
              isMuted: isMutedRef.current,
              joinedAt: Date.now(),
            },
          ]);
        });

        peer.on('error', (err) => {
          if (err.type === 'unavailable-id' && attemptsLeft > 1) {
            peer.destroy();
            attemptCreate(attemptsLeft - 1);
            return;
          }
          setErrorMessage(
            err.message || 'Unable to start ride lobby. Check your internet connection.'
          );
          setConnectionState('error');
        });
      };

      attemptCreate(3);
    },
    [initializeAudioPipeline, leaveRide, setupPeerInstance, updateRidersState]
  );

  const joinLobby = useCallback(
    async (rawCode: string, riderName: string) => {
      const parsedCode = parseRoomCode(rawCode);
      if (!parsedCode) {
        setErrorMessage('Enter a valid 4-character ride code (e.g., 4K9A or RIDE-4K9A).');
        return;
      }

      leaveRide();
      setErrorMessage(null);
      setConnectionState('initializing');

      const cleanName = riderName.trim() || 'Rider';
      myNameRef.current = cleanName;
      isHostRef.current = false;
      setIsHost(false);

      await initializeAudioPipeline();

      const riderId = generateRiderPeerId();
      const hostId = toHostPeerId(parsedCode);
      const peer = setupPeerInstance(riderId);
      peerRef.current = peer;

      let joinTimeout: number | null = window.setTimeout(() => {
        setErrorMessage(`Ride lobby RIDE-${parsedCode} could not be reached.`);
        setConnectionState('error');
      }, 12000);

      peer.on('open', (id) => {
        myPeerIdRef.current = id;
        setMyPeerId(id);

        const hostConn = peer.connect(hostId, {
          reliable: true,
          metadata: { name: cleanName, isMuted: isMutedRef.current },
        });

        hostConn.on('open', () => {
          if (joinTimeout) {
            window.clearTimeout(joinTimeout);
            joinTimeout = null;
          }
          setRoomCode(parsedCode);
          setConnectionState('connected');
        });

        attachDataConnectionHandlers(hostConn);
      });

      peer.on('error', (err) => {
        if (joinTimeout) {
          window.clearTimeout(joinTimeout);
          joinTimeout = null;
        }
        if (err.type === 'peer-unavailable') {
          setErrorMessage(`No active ride found for code RIDE-${parsedCode}.`);
        } else {
          setErrorMessage(err.message || 'Could not connect to ride lobby.');
        }
        setConnectionState('error');
      });
    },
    [
      attachDataConnectionHandlers,
      initializeAudioPipeline,
      leaveRide,
      setupPeerInstance,
    ]
  );

  const toggleMute = useCallback(() => {
    const nextMuted = !isMutedRef.current;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);

    pipelineRef.current?.resumeContext().catch(() => {});
    pipelineRef.current?.setMuted(nextMuted);

    const myId = myPeerIdRef.current;
    if (myId) {
      const nextRoster = ridersRef.current.map((r) =>
        r.peerId === myId ? { ...r, isMuted: nextMuted } : r
      );
      updateRidersState(nextRoster);
      broadcastToAllData({ type: 'rider-mute', peerId: myId, isMuted: nextMuted });
    }
  }, [broadcastToAllData, updateRidersState]);

  const toggleChimesMuted = useCallback(() => {
    setChimesMuted((prev) => {
      const next = !prev;
      chimesMutedRef.current = next;
      pipelineRef.current?.setChimesMuted(next);
      try {
        localStorage.setItem('motomesh_chimes_muted', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const updateDspSettings = useCallback((next: Partial<AudioDspSettings>) => {
    setDspSettings((prev) => {
      const merged = { ...prev, ...next };
      pipelineRef.current?.updateSettings(merged);
      return merged;
    });
  }, []);

  const resyncLocalAudio = useCallback(async () => {
    setConnectionState('reconnecting');
    setStatusNote('Re-syncing local WebRTC audio & ICE candidates...');

    try {
      await pipelineRef.current?.resumeContext();

      // Re-acquire signaling socket silently if online
      if (peerRef.current && peerRef.current.disconnected && !peerRef.current.destroyed) {
        try {
          peerRef.current.reconnect();
        } catch {
          // Offline mode: expected to stay disconnected from PeerServer
        }
      }

      // Recreate any missing or stalled MediaConnections (for both Host and Riders)
      const peer = peerRef.current;
      const myId = myPeerIdRef.current;
      const stream = processedStreamRef.current;

      if (peer && myId && stream) {
        for (const rider of ridersRef.current) {
          if (rider.peerId === myId) continue;
          const existing = mediaConnsRef.current.get(rider.peerId);
          const pc = existing?.peerConnection;
          const stalled =
            !existing ||
            !existing.open ||
            !pc ||
            pc.iceConnectionState === 'failed' ||
            pc.iceConnectionState === 'closed' ||
            pc.connectionState === 'failed' ||
            pc.connectionState === 'closed' ||
            pc.signalingState === 'closed';

          if (stalled && !peer.disconnected && !peer.destroyed) {
            try {
              existing?.close();
            } catch {
              // ignore
            }
            try {
              const freshCall = peer.call(rider.peerId, stream);
              if (freshCall) {
                attachMediaConnectionHandlers(freshCall);
              }
            } catch {
              // ignore when offline
            }
          }
        }
      }

      const peerIds = Array.from(mediaConnsRef.current.keys());
      await Promise.all(peerIds.map((pid) => performIceRestartForPeer(pid)));

      // If any roster peer lost its MediaConnection while signaling is up, re-call
      ensureMeshCallsForRoster(ridersRef.current);

      // Explicitly re-attach remote MediaStream tracks to <audio> elements and call .play()
      refreshRemoteAudioFromReceivers();

      pipelineRef.current?.playCue('resync');
      setStatusNote('Local audio sync dispatched.');
    } finally {
      window.setTimeout(() => {
        setConnectionState((prev) => (prev === 'reconnecting' ? 'connected' : prev));
      }, 900);
    }
  }, [
    attachMediaConnectionHandlers,
    ensureMeshCallsForRoster,
    performIceRestartForPeer,
    refreshRemoteAudioFromReceivers,
  ]);

  const attachMusicElement = useCallback((el: HTMLAudioElement) => {
    pipelineRef.current?.attachMusicElement(el);
  }, []);

  const setMusicVolume = useCallback((volume: number) => {
    pipelineRef.current?.setMusicVolume(volume);
  }, []);

  const setShareMusicWithLobby = useCallback((share: boolean) => {
    pipelineRef.current?.setShareMusicWithLobby(share);
  }, []);

  const retryMicrophone = useCallback(async () => {
    const stream = await initializeAudioPipeline();
    // Replace audio sender tracks on any active RTCPeerConnections
    const newTrack = stream.getAudioTracks()[0];
    if (newTrack) {
      mediaConnsRef.current.forEach((call) => {
        const senders = call.peerConnection?.getSenders() ?? [];
        const audioSender = senders.find((s) => s.track?.kind === 'audio' || !s.track);
        if (audioSender) {
          audioSender.replaceTrack(newTrack).catch(() => {});
        }
      });
    }
  }, [initializeAudioPipeline]);

  const clearError = useCallback(() => {
    setErrorMessage(null);
    if (connectionState === 'error') {
      setConnectionState('idle');
    }
  }, [connectionState]);

  // Poll remote audio analyser levels (100ms) + inspect WebRTC ICE candidate stats (2s)
  useEffect(() => {
    if (connectionState === 'idle') return;

    const levelInterval = window.setInterval(() => {
      const nextTelemetry: Record<string, PeerTelemetry> = {};
      const myId = myPeerIdRef.current;

      if (myId) {
        const currentMeter = micMeterRef.current;
        nextTelemetry[myId] = {
          level: currentMeter.outputLevel,
          speaking:
            !isMutedRef.current && currentMeter.gateOpen && currentMeter.outputLevel > 6,
          routeType: 'local-lan',
          iceState: 'connected',
        };
      }

      ridersRef.current.forEach((rider) => {
        if (rider.peerId === myId) return;
        const analyser = remoteAnalysersRef.current.get(rider.peerId);
        const level = analyser ? analyser.getLevel() : 0;
        const cached = routeCacheRef.current.get(rider.peerId);
        nextTelemetry[rider.peerId] = {
          level,
          speaking: !rider.isMuted && level > 8,
          routeType: cached?.routeType ?? 'connecting',
          iceState: cached?.iceState ?? 'new',
        };
      });

      setTelemetry(nextTelemetry);
    }, 90);

    const statsInterval = window.setInterval(async () => {
      for (const [peerId, call] of mediaConnsRef.current.entries()) {
        const pc = call.peerConnection;
        if (!pc) continue;
        try {
          const stats = await pc.getStats();
          let activeLocalId: string | null = null;
          let activeRemoteId: string | null = null;

          stats.forEach((report) => {
            if (
              report.type === 'candidate-pair' &&
              (report.nominated || report.state === 'succeeded')
            ) {
              activeLocalId = report.localCandidateId;
              activeRemoteId = report.remoteCandidateId;
            }
          });

          let localType: string | undefined;
          let remoteType: string | undefined;

          stats.forEach((report) => {
            if (report.id === activeLocalId) {
              localType = report.candidateType;
            }
            if (report.id === activeRemoteId) {
              remoteType = report.candidateType;
            }
          });

          let routeType: PeerRouteType = 'connecting';
          if (localType === 'host' && remoteType === 'host') {
            routeType = 'local-lan';
          } else if (
            localType === 'srflx' ||
            remoteType === 'srflx' ||
            localType === 'prflx' ||
            remoteType === 'prflx'
          ) {
            routeType = 'stun-p2p';
          } else if (localType === 'relay' || remoteType === 'relay') {
            routeType = 'relay';
          } else if (
            pc.iceConnectionState === 'connected' ||
            pc.iceConnectionState === 'completed'
          ) {
            routeType = 'stun-p2p';
          } else if (
            pc.iceConnectionState === 'failed' ||
            pc.iceConnectionState === 'closed'
          ) {
            routeType = 'disconnected';
          }

          routeCacheRef.current.set(peerId, {
            routeType,
            iceState: pc.iceConnectionState,
          });
        } catch {
          // getStats may throw if pc closed mid-poll
        }
      }
    }, 2000);

    return () => {
      window.clearInterval(levelInterval);
      window.clearInterval(statsInterval);
    };
  }, [connectionState]);

  // Auto-recover bidirectional audio when mobile data toggles / network interface changes
  useEffect(() => {
    if (connectionState === 'idle') return;

    let debounceTimer: number | null = null;
    const handleNetworkChange = () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        resyncLocalAudio();
      }, 1000);
    };

    window.addEventListener('online', handleNetworkChange);
    window.addEventListener('offline', handleNetworkChange);

    const navConn = (
      navigator as unknown as {
        connection?: EventTarget;
      }
    ).connection;
    navConn?.addEventListener('change', handleNetworkChange);

    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      window.removeEventListener('online', handleNetworkChange);
      window.removeEventListener('offline', handleNetworkChange);
      navConn?.removeEventListener('change', handleNetworkChange);
    };
  }, [connectionState, resyncLocalAudio]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      leaveRide();
    };
  }, [leaveRide]);

  return {
    roomCode,
    myPeerId,
    isHost,
    riders,
    remoteStreams,
    telemetry,
    isMuted,
    chimesMuted,
    micStatus,
    micMeter,
    dspSettings,
    connectionState,
    errorMessage,
    statusNote,
    audioResyncNonce,
    createLobby,
    joinLobby,
    leaveRide,
    toggleMute,
    toggleChimesMuted,
    updateDspSettings,
    resyncLocalAudio,
    retryMicrophone,
    clearError,
    attachMusicElement,
    setMusicVolume,
    setShareMusicWithLobby,
  };
}
