import { useState } from 'react';
import { HomeScreen } from './components/HomeScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { useMotoMesh } from './webrtc/useMotoMesh';

const STORAGE_NAME_KEY = 'motomesh_rider_name';

export default function App() {
  const [savedName, setSavedName] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_NAME_KEY) || '';
    } catch {
      return '';
    }
  });

  const mesh = useMotoMesh();

  const handleNameChange = (name: string) => {
    setSavedName(name);
    try {
      localStorage.setItem(STORAGE_NAME_KEY, name);
    } catch {
      // ignore storage failure
    }
  };

  if (mesh.roomCode && mesh.connectionState !== 'idle') {
    return (
      <LobbyScreen
        roomCode={mesh.roomCode}
        myPeerId={mesh.myPeerId}
        isHost={mesh.isHost}
        riders={mesh.riders}
        remoteStreams={mesh.remoteStreams}
        telemetry={mesh.telemetry}
        isMuted={mesh.isMuted}
        chimesMuted={mesh.chimesMuted}
        micStatus={mesh.micStatus}
        micMeter={mesh.micMeter}
        dspSettings={mesh.dspSettings}
        isReconnecting={mesh.connectionState === 'reconnecting'}
        statusNote={mesh.statusNote}
        audioResyncNonce={mesh.audioResyncNonce}
        onToggleMute={mesh.toggleMute}
        onToggleChimesMuted={mesh.toggleChimesMuted}
        onUpdateDsp={mesh.updateDspSettings}
        onResyncAudio={mesh.resyncLocalAudio}
        onRetryMic={mesh.retryMicrophone}
        onLeaveRide={mesh.leaveRide}
        onAttachMusicElement={mesh.attachMusicElement}
        onSetMusicVolume={mesh.setMusicVolume}
        onSetShareMusicWithLobby={mesh.setShareMusicWithLobby}
      />
    );
  }

  return (
    <HomeScreen
      defaultName={savedName}
      onNameChange={handleNameChange}
      onCreateLobby={mesh.createLobby}
      onJoinLobby={mesh.joinLobby}
      isLoading={mesh.connectionState === 'initializing'}
      errorMessage={mesh.errorMessage}
      onClearError={mesh.clearError}
    />
  );
}
