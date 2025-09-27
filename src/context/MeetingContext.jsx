import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AgoraRTC from 'agora-rtc-sdk-ng';
import AgoraRTM from 'agora-rtm-sdk';

const TURN_DURATION_MS = 2 * 60 * 1000;
const MAX_PARTICIPANTS = 17;
const PROMPTS = [
  'Share your current focus and biggest obstacle.',
  'What support do you need from the team?',
  'Call out a recent win or learning.',
  'What is one action you will take after this meeting?',
  'Highlight a risk or concern we should address.'
];

const MeetingContext = createContext(null);

const defaultParticipant = (uid) => ({
  uid,
  name: `Guest ${uid}`,
  isLocal: false,
  audioTrack: null,
  videoTrack: null,
  joinedAt: Date.now()
});

const computeHostUid = (participants) => {
  if (!participants.length) {
    return null;
  }
  return participants.reduce((min, participant) =>
    participant.uid < min ? participant.uid : min,
    participants[0].uid
  );
};

export const MeetingProvider = ({ children }) => {
  const [meetingState, setMeetingState] = useState({
    joined: false,
    roomId: null,
    displayName: null,
    queue: [],
    currentSpeakerUid: null,
    speakerDeadline: null,
    promptIndex: 0,
    hostUid: null,
    error: null
  });
  const [isHost, setIsHost] = useState(false);
  const [countdownSeconds, setCountdownSeconds] = useState(null);

  const participantsRef = useRef(new Map());
  const [participantsVersion, setParticipantsVersion] = useState(0);
  const clientRef = useRef(null);
  const localTracksRef = useRef({ audio: null, video: null });
  const localUidRef = useRef(null);
  const rtmClientRef = useRef(null);
  const rtmChannelRef = useRef(null);
  const rtmChannelHandlerRef = useRef(null);
  const messagingReadyRef = useRef(false);
  const hostTimeoutRef = useRef(null);
  const isHostRef = useRef(false);

  const refreshParticipants = () => setParticipantsVersion((prev) => prev + 1);

  const getParticipantsArray = () => Array.from(participantsRef.current.values());

  const sendMessage = async (payload) => {
    const channel = rtmChannelRef.current;
    if (!channel) {
      return;
    }
    try {
      await channel.sendMessage({ text: JSON.stringify(payload) });
    } catch (err) {
      console.warn('Failed to send RTM channel message', err);
    }
  };

  const cleanupMessaging = async () => {
    messagingReadyRef.current = false;
    const channel = rtmChannelRef.current;
    const handler = rtmChannelHandlerRef.current;
    if (channel) {
      try {
        if (handler) {
          channel.off('ChannelMessage', handler);
        }
        await channel.leave();
      } catch (err) {
        console.warn('Failed to leave RTM channel', err);
      }
    }
    rtmChannelRef.current = null;
    rtmChannelHandlerRef.current = null;
    const rtmClient = rtmClientRef.current;
    if (rtmClient) {
      try {
        await rtmClient.logout();
      } catch (err) {
        console.warn('Failed to logout RTM client', err);
      }
    }
    rtmClientRef.current = null;
  };

  const setupMessaging = async ({ appId, roomId, uid }) => {
    const rtmClient = AgoraRTM.createInstance(appId, { logFilter: AgoraRTM.LOG_FILTER_WARNING });
    let channel;
    let handler;
    try {
      await rtmClient.login({ uid: String(uid) });
      channel = rtmClient.createChannel(roomId);
      handler = ({ text }) => {
        handleStreamMessage(text);
      };
      channel.on('ChannelMessage', handler);
      await channel.join();
    } catch (err) {
      try {
        if (channel && handler) {
          channel.off('ChannelMessage', handler);
        }
      } catch (detachError) {
        console.warn('Failed to detach RTM handler after setup failure', detachError);
      }
      try {
        if (channel) {
          await channel.leave();
        }
      } catch (leaveError) {
        console.warn('Failed to leave RTM channel after setup failure', leaveError);
      }
      try {
        await rtmClient.logout();
      } catch (logoutError) {
        console.warn('Failed to logout RTM client after setup failure', logoutError);
      }
      throw err;
    }
    rtmClientRef.current = rtmClient;
    rtmChannelRef.current = channel;
    rtmChannelHandlerRef.current = handler;
    messagingReadyRef.current = true;
    return 'rtm';
  };

  const clearHostTimeout = () => {
    if (hostTimeoutRef.current) {
      clearTimeout(hostTimeoutRef.current);
      hostTimeoutRef.current = null;
    }
  };

  const advanceTurnInternal = () => {
    setMeetingState((prev) => {
      if (!prev.queue.length) {
        return {
          ...prev,
          currentSpeakerUid: null,
          speakerDeadline: null
        };
      }
      const currentIndex = prev.queue.indexOf(prev.currentSpeakerUid);
      const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % prev.queue.length;
      const nextSpeaker = prev.queue[nextIndex];
      return {
        ...prev,
        currentSpeakerUid: nextSpeaker,
        speakerDeadline: Date.now() + TURN_DURATION_MS,
        promptIndex: (prev.promptIndex + 1) % PROMPTS.length
      };
    });
  };

  const broadcastState = () => {
    if (!isHostRef.current || !messagingReadyRef.current) {
      return;
    }
    const payload = {
      type: 'STATE_SYNC',
      data: {
        hostUid: meetingState.hostUid,
        currentSpeakerUid: meetingState.currentSpeakerUid,
        speakerDeadline: meetingState.speakerDeadline,
        promptIndex: meetingState.promptIndex,
        queue: meetingState.queue,
        participants: getParticipantsArray().map((participant) => ({
          uid: participant.uid,
          name: participant.name
        }))
      },
      timestamp: Date.now()
    };
    sendMessage(payload);
  };

  const updateHostRole = () => {
    const participants = getParticipantsArray();
    const hostUid = computeHostUid(participants);
    setMeetingState((prev) => ({ ...prev, hostUid }));
    const localUid = localUidRef.current;
    const shouldBeHost = hostUid != null && localUid === hostUid;
    if (shouldBeHost === isHostRef.current) {
      return;
    }
    isHostRef.current = shouldBeHost;
    setIsHost(shouldBeHost);
    if (shouldBeHost) {
      setMeetingState((prev) => {
        let queue = prev.queue.filter((uid) => participantsRef.current.has(uid));
        if (!queue.length) {
          queue = participants.map((participant) => participant.uid);
        }
        queue = queue.slice(0, MAX_PARTICIPANTS);
        let currentSpeakerUid = prev.currentSpeakerUid;
        let speakerDeadline = prev.speakerDeadline;
        if (!queue.includes(currentSpeakerUid)) {
          currentSpeakerUid = queue[0] ?? null;
          speakerDeadline = currentSpeakerUid ? Date.now() + TURN_DURATION_MS : null;
        } else if (!speakerDeadline) {
          speakerDeadline = Date.now() + TURN_DURATION_MS;
        }
        return {
          ...prev,
          queue,
          currentSpeakerUid,
          speakerDeadline
        };
      });
    } else {
      clearHostTimeout();
    }
  };

  const registerRemoteUser = (user) => {
    const participant = participantsRef.current.get(user.uid) || defaultParticipant(user.uid);
    participant.isLocal = false;
    participant.joinedAt = participant.joinedAt || Date.now();
    participantsRef.current.set(user.uid, participant);
    refreshParticipants();
    updateHostRole();
  };

  const handleUserPublished = async (user, mediaType) => {
    const client = clientRef.current;
    if (!client) {
      return;
    }
    await client.subscribe(user, mediaType);
    const participant = participantsRef.current.get(user.uid) || defaultParticipant(user.uid);
    if (mediaType === 'video') {
      participant.videoTrack = user.videoTrack;
    }
    if (mediaType === 'audio') {
      participant.audioTrack = user.audioTrack;
      participant.audioTrack.play();
      try {
        participant.audioTrack.setVolume(meetingState.currentSpeakerUid === user.uid ? 100 : 0);
      } catch (err) {
        console.warn('Failed to set remote audio volume', err);
      }
    }
    participantsRef.current.set(user.uid, participant);
    refreshParticipants();
  };

  const handleUserUnpublished = (user, mediaType) => {
    const participant = participantsRef.current.get(user.uid);
    if (!participant) {
      return;
    }
    if (mediaType === 'video' && participant.videoTrack) {
      participant.videoTrack.stop();
      participant.videoTrack = null;
    }
    if (mediaType === 'audio' && participant.audioTrack) {
      participant.audioTrack.stop();
      participant.audioTrack = null;
    }
    participantsRef.current.set(user.uid, participant);
    refreshParticipants();
  };

  const handleUserLeft = (user) => {
    const participant = participantsRef.current.get(user.uid);
    if (participant?.videoTrack) {
      participant.videoTrack.stop();
    }
    if (participant?.audioTrack) {
      participant.audioTrack.stop();
    }
    participantsRef.current.delete(user.uid);
    refreshParticipants();
    if (isHostRef.current) {
      setMeetingState((prev) => {
        const queue = prev.queue.filter((uid) => uid !== user.uid);
        if (!queue.length) {
          return {
            ...prev,
            queue,
            currentSpeakerUid: null,
            speakerDeadline: null
          };
        }
        if (prev.currentSpeakerUid !== user.uid) {
          return {
            ...prev,
            queue
          };
        }
        const currentIndex = prev.queue.indexOf(user.uid);
        const nextIndex = currentIndex >= queue.length ? 0 : currentIndex;
        const nextSpeaker = queue[nextIndex];
        return {
          ...prev,
          queue,
          currentSpeakerUid: nextSpeaker,
          speakerDeadline: Date.now() + TURN_DURATION_MS,
          promptIndex: (prev.promptIndex + 1) % PROMPTS.length
        };
      });
    }
    updateHostRole();
  };

  const handleStreamMessage = (rawData) => {
    if (!rawData) {
      return;
    }
    let message;
    try {
      if (typeof rawData === 'string') {
        message = JSON.parse(rawData);
      } else if (rawData instanceof ArrayBuffer) {
        message = JSON.parse(new TextDecoder().decode(rawData));
      } else {
        message = JSON.parse(String(rawData));
      }
    } catch (err) {
      console.warn('Failed to parse data stream message', err);
      return;
    }
    switch (message.type) {
      case 'INTRODUCE': {
        const { uid, name } = message.data || {};
        if (!uid) {
          return;
        }
        const participant = participantsRef.current.get(uid) || defaultParticipant(uid);
        participant.name = name || participant.name;
        participantsRef.current.set(uid, participant);
        refreshParticipants();
        if (isHostRef.current) {
          setMeetingState((prev) => {
            if (prev.queue.includes(uid)) {
              return prev;
            }
            if (prev.queue.length >= MAX_PARTICIPANTS) {
              sendMessage({ type: 'ROOM_FULL', data: { targetUid: uid } });
              return prev;
            }
            const queue = [...prev.queue, uid];
            const currentSpeakerUid = prev.currentSpeakerUid ?? uid;
            const speakerDeadline = prev.currentSpeakerUid
              ? prev.speakerDeadline
              : Date.now() + TURN_DURATION_MS;
            return {
              ...prev,
              queue,
              currentSpeakerUid,
              speakerDeadline
            };
          });
        }
        break;
      }
      case 'STATE_SYNC': {
        if (isHostRef.current) {
          break;
        }
        const data = message.data || {};
        const queue = Array.isArray(data.queue) ? data.queue : [];
        setMeetingState((prev) => ({
          ...prev,
          hostUid: data.hostUid ?? prev.hostUid,
          queue,
          currentSpeakerUid: data.currentSpeakerUid ?? null,
          speakerDeadline: data.speakerDeadline ?? null,
          promptIndex: typeof data.promptIndex === 'number' ? data.promptIndex : prev.promptIndex
        }));
        if (Array.isArray(data.participants)) {
          data.participants.forEach(({ uid, name }) => {
            if (!uid) {
              return;
            }
            const participant = participantsRef.current.get(uid) || defaultParticipant(uid);
            participant.name = name || participant.name;
            participantsRef.current.set(uid, participant);
          });
          refreshParticipants();
        }
        break;
      }
      case 'ROOM_FULL': {
        const { targetUid } = message.data || {};
        if (targetUid && targetUid === localUidRef.current) {
          setMeetingState((prev) => ({
            ...prev,
            error: 'The room is at capacity (17 participants).'
          }));
          leaveMeeting();
        }
        break;
      }
      case 'REQUEST_STATE': {
        if (isHostRef.current) {
          broadcastState();
        }
        break;
      }
      case 'ADVANCE_TURN': {
        if (isHostRef.current) {
          advanceTurnInternal();
        }
        break;
      }
      default:
        break;
    }
  };

  const setupClientListeners = (client) => {
    client.on('user-joined', registerRemoteUser);
    client.on('user-published', handleUserPublished);
    client.on('user-unpublished', handleUserUnpublished);
    client.on('user-left', handleUserLeft);
    client.on('stream-message', (uid, streamId, data) => {
      handleStreamMessage(data);
    });
  };

  const removeClientListeners = (client) => {
    client.off('user-joined', registerRemoteUser);
    client.off('user-published', handleUserPublished);
    client.off('user-unpublished', handleUserUnpublished);
    client.off('user-left', handleUserLeft);
    client.off('stream-message');
  };

  const joinMeeting = async ({ roomId, displayName }) => {
    if (meetingState.joined) {
      return;
    }
    const appId = import.meta.env.VITE_AGORA_APP_ID;
    if (!appId) {
      setMeetingState((prev) => ({
        ...prev,
        error: 'Missing VITE_AGORA_APP_ID environment variable.'
      }));
      return;
    }
    try {
      const client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
      clientRef.current = client;
      setupClientListeners(client);
      const token = import.meta.env.VITE_AGORA_TOKEN || null;
      const uid = await client.join(appId, roomId, token || null, null);
      localUidRef.current = uid;
      try {
        await client.setClientRole('host');
      } catch (err) {
        console.warn('Failed to set client role to host', err);
      }
      (client.remoteUsers || []).forEach((user) => registerRemoteUser(user));
      if ((client.remoteUsers || []).length >= MAX_PARTICIPANTS) {
        setMeetingState((prev) => ({
          ...prev,
          error: 'The room is full. Try again later.'
        }));
        await client.leave();
        clientRef.current = null;
        return;
      }
      const [audioTrack, videoTrack] = await AgoraRTC.createMicrophoneAndCameraTracks();
      localTracksRef.current = { audio: audioTrack, video: videoTrack };
      participantsRef.current.set(uid, {
        uid,
        name: displayName,
        isLocal: true,
        audioTrack,
        videoTrack,
        joinedAt: Date.now()
      });
      refreshParticipants();
      await client.publish([audioTrack, videoTrack]);
      await setupMessaging({ appId, roomId, uid });
      setMeetingState((prev) => ({
        ...prev,
        joined: true,
        roomId,
        displayName,
        error: null
      }));
      updateHostRole();
      sendMessage({ type: 'INTRODUCE', data: { uid, name: displayName } });
      sendMessage({ type: 'REQUEST_STATE', data: { uid } });
    } catch (err) {
      console.error(err);
      const client = clientRef.current;
      if (client) {
        try {
          removeClientListeners(client);
          await client.leave();
        } catch (leaveError) {
          console.warn('Cleanup after join failure failed', leaveError);
        }
        clientRef.current = null;
      }
      await cleanupMessaging();
      Object.values(localTracksRef.current).forEach((track) => {
        if (track) {
          try {
            track.stop();
            track.close();
          } catch (trackError) {
            console.warn('Failed to release local track after join failure', trackError);
          }
        }
      });
      localTracksRef.current = { audio: null, video: null };
      setMeetingState((prev) => ({
        ...prev,
        joined: false,
        roomId: null,
        error: err.message || 'Failed to join the meeting.'
      }));
    }
  };

  const leaveMeeting = async () => {
    const client = clientRef.current;
    clearHostTimeout();
    if (client) {
      try {
        const tracks = [];
        if (localTracksRef.current.audio) {
          tracks.push(localTracksRef.current.audio);
        }
        if (localTracksRef.current.video) {
          tracks.push(localTracksRef.current.video);
        }
        if (tracks.length) {
          await client.unpublish(tracks);
        }
        await client.leave();
      } catch (err) {
        console.warn('Failed to leave cleanly', err);
      }
      removeClientListeners(client);
    }
    await cleanupMessaging();
    Object.values(localTracksRef.current).forEach((track) => {
      if (track) {
        track.stop();
        track.close();
      }
    });
    participantsRef.current.forEach((participant) => {
      if (participant.audioTrack) {
        participant.audioTrack.stop();
      }
      if (participant.videoTrack) {
        participant.videoTrack.stop();
      }
    });
    participantsRef.current.clear();
    refreshParticipants();
    clientRef.current = null;
    localTracksRef.current = { audio: null, video: null };
    localUidRef.current = null;
    isHostRef.current = false;
    setIsHost(false);
    setMeetingState({
      joined: false,
      roomId: null,
      displayName: null,
      queue: [],
      currentSpeakerUid: null,
      speakerDeadline: null,
      promptIndex: 0,
      hostUid: null,
      error: null
    });
  };

  useEffect(() => {
    const audioTrack = localTracksRef.current.audio;
    const localUid = localUidRef.current;
    if (!audioTrack || !localUid) {
      return;
    }
    const shouldUnmute = meetingState.currentSpeakerUid === localUid;
    audioTrack.setMuted(!shouldUnmute);
  }, [meetingState.currentSpeakerUid]);

  useEffect(() => {
    participantsRef.current.forEach((participant) => {
      if (!participant.audioTrack || participant.uid === localUidRef.current) {
        return;
      }
      try {
        participant.audioTrack.setVolume(
          meetingState.currentSpeakerUid === participant.uid ? 100 : 0
        );
      } catch (err) {
        console.warn('Failed to adjust remote audio volume', err);
      }
    });
  }, [meetingState.currentSpeakerUid, participantsVersion]);

  useEffect(() => {
    if (!meetingState.speakerDeadline) {
      setCountdownSeconds(null);
      return;
    }
    const update = () => {
      const remaining = Math.max(0, meetingState.speakerDeadline - Date.now());
      setCountdownSeconds(Math.ceil(remaining / 1000));
    };
    update();
    const interval = setInterval(update, 500);
    return () => clearInterval(interval);
  }, [meetingState.speakerDeadline]);

  useEffect(() => {
    if (!isHost) {
      clearHostTimeout();
      return;
    }
    if (!meetingState.currentSpeakerUid || !meetingState.speakerDeadline) {
      clearHostTimeout();
      return;
    }
    clearHostTimeout();
    const ms = Math.max(0, meetingState.speakerDeadline - Date.now());
    hostTimeoutRef.current = setTimeout(() => {
      advanceTurnInternal();
    }, ms);
    return () => clearHostTimeout();
  }, [isHost, meetingState.currentSpeakerUid, meetingState.speakerDeadline, meetingState.queue]);

  useEffect(() => {
    if (!isHost || !meetingState.joined) {
      return;
    }
    broadcastState();
  }, [isHost, meetingState.queue, meetingState.currentSpeakerUid, meetingState.speakerDeadline, meetingState.promptIndex, participantsVersion, meetingState.hostUid, meetingState.joined]);

  const participants = useMemo(() => {
    const queueOrder = meetingState.queue;
    const entries = Array.from(participantsRef.current.values()).map((participant) => ({
      ...participant,
      isCurrentSpeaker: meetingState.currentSpeakerUid === participant.uid,
      isHost: meetingState.hostUid === participant.uid
    }));
    entries.sort((a, b) => {
      const indexA = queueOrder.indexOf(a.uid);
      const indexB = queueOrder.indexOf(b.uid);
      if (indexA === -1 && indexB === -1) {
        return a.joinedAt - b.joinedAt;
      }
      if (indexA === -1) {
        return 1;
      }
      if (indexB === -1) {
        return -1;
      }
      return indexA - indexB;
    });
    return entries;
  }, [meetingState.queue, meetingState.currentSpeakerUid, meetingState.hostUid, participantsVersion]);

  const advanceTurn = () => {
    if (isHostRef.current) {
      advanceTurnInternal();
      return;
    }
    sendMessage({ type: 'ADVANCE_TURN' });
  };

  return (
    <MeetingContext.Provider
      value={{
        participants,
        joinMeeting,
        leaveMeeting,
        meetingState,
        countdownSeconds,
        prompts: PROMPTS,
        localUid: localUidRef.current,
        advanceTurn,
        isHost
      }}
    >
      {children}
    </MeetingContext.Provider>
  );
};

export const useMeeting = () => {
  const context = useContext(MeetingContext);
  if (!context) {
    throw new Error('useMeeting must be used within MeetingProvider');
  }
  return context;
};
