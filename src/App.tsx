import {useCallback, useEffect, useState} from 'react';
import {MobileNav} from './components/MobileNav.tsx';
import {Navbar} from './components/Navbar.tsx';
import {OfflineIndicator} from './components/OfflineIndicator.tsx';
import {useBackendHealth} from './hooks/useBackendHealth.ts';
import {useStealthSession} from './hooks/useStealthSession.ts';
import {ChatScreen} from './screens/ChatScreen.tsx';
import {CreateRoomScreen} from './screens/CreateRoomScreen.tsx';
import {JoinRoomScreen, parseInviteInput} from './screens/JoinRoomScreen.tsx';
import {LandingScreen} from './screens/LandingScreen.tsx';
import {SecurityScreen} from './screens/SecurityScreen.tsx';
import type {AppScreen, RoomSession} from './types/stealth.ts';

export default function App() {
  const [activeScreen, setActiveScreen] = useState<AppScreen>('landing');
  const [activeRoom, setActiveRoom] = useState<RoomSession | null>(null);
  const [pendingInvite, setPendingInvite] = useState<{
    roomCode: string;
    inviteToken: string;
  } | null>(null);
  const {health, refresh} = useBackendHealth();

  const handleRoomEnded = useCallback(() => {
    setActiveRoom(null);
    setActiveScreen('landing');
  }, []);

  const session = useStealthSession(activeRoom, handleRoomEnded);

  // Parse invitation links (#room=...&t=...) on load and immediately scrub URL fragment from history
  useEffect(() => {
    const parsed = parseInviteInput(window.location.href);
    if (parsed) {
      setPendingInvite(parsed);
      setActiveScreen('join');
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  const handleOpenRoom = (room: RoomSession) => {
    setActiveRoom(room);
    setPendingInvite(null);
    setActiveScreen('chat');
  };

  return (
    <div className="min-h-dvh bg-[#090D16] text-slate-100 pb-16 md:pb-0">
      <Navbar activeScreen={activeScreen} onNavigate={setActiveScreen} />

      <main className="stealth-page">
        {activeScreen === 'landing' && (
          <LandingScreen
            onNavigate={setActiveScreen}
            health={health}
            onRefreshHealth={refresh}
          />
        )}
        {activeScreen === 'create' && <CreateRoomScreen onOpenRoom={handleOpenRoom} />}
        {activeScreen === 'join' && (
          <JoinRoomScreen initialInvite={pendingInvite} onJoinRoom={handleOpenRoom} />
        )}
        {activeScreen === 'chat' && (
          <ChatScreen
            room={activeRoom}
            connectionStatus={session.connectionStatus}
            messages={session.messages}
            peers={session.peers}
            localFingerprint={session.localFingerprint}
            sessionError={session.sessionError}
            onSendMessage={session.sendEncryptedMessage}
            onToggleVerifyPeer={session.togglePeerVerified}
            onClearLocalMessages={session.clearLocalMessages}
            onLeaveRoom={session.leaveRoom}
            onDestroyRoom={session.destroyRoom}
            onNavigate={setActiveScreen}
          />
        )}
        {activeScreen === 'security' && (
          <SecurityScreen
            activeRoom={activeRoom}
            connectionStatus={session.connectionStatus}
            localFingerprint={session.localFingerprint}
            peers={session.peers}
            health={health}
            onToggleVerifyPeer={session.togglePeerVerified}
            onRefreshHealth={refresh}
          />
        )}
      </main>

      <MobileNav activeScreen={activeScreen} onNavigate={setActiveScreen} />
      <OfflineIndicator />
    </div>
  );
}
