import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import ParticipantTile from '../components/ParticipantTile';
import { useMeeting } from '../context/MeetingContext';
import '../styles/room.css';

const Room = () => {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const {
    joinMeeting,
    leaveMeeting,
    meetingState,
    participants,
    countdownSeconds,
    prompts,
    localUid,
    advanceTurn,
    isHost
  } = useMeeting();
  const [displayName, setDisplayName] = useState(() => sessionStorage.getItem('displayName') || '');
  const [joining, setJoining] = useState(false);
  const [localError, setLocalError] = useState(null);

  const activePrompt = useMemo(() => {
    if (meetingState.currentSpeakerUid == null) {
      return 'Waiting for host to start the first turn.';
    }
    const index = meetingState.promptIndex % prompts.length;
    return prompts[index];
  }, [meetingState.currentSpeakerUid, meetingState.promptIndex, prompts]);

  const currentSpeaker = useMemo(
    () => participants.find((participant) => participant.uid === meetingState.currentSpeakerUid),
    [participants, meetingState.currentSpeakerUid]
  );

  const upcomingSpeakers = useMemo(() => {
    return meetingState.queue
      .filter((uid) => uid !== meetingState.currentSpeakerUid)
      .map((uid) => participants.find((participant) => participant.uid === uid))
      .filter(Boolean)
      .slice(0, 4);
  }, [meetingState.queue, meetingState.currentSpeakerUid, participants]);

  const handleJoin = async (event) => {
    event.preventDefault();
    if (!displayName.trim()) {
      setLocalError('Please enter your name to join the meeting.');
      return;
    }
    try {
      setJoining(true);
      setLocalError(null);
      sessionStorage.setItem('displayName', displayName.trim());
      await joinMeeting({ roomId, displayName: displayName.trim() });
    } catch (err) {
      setLocalError(err.message || 'Unable to join the meeting.');
    } finally {
      setJoining(false);
    }
  };

  const handleLeave = async () => {
    await leaveMeeting();
    navigate('/');
  };

  useEffect(() => {
    if (meetingState.error) {
      setLocalError(meetingState.error);
    }
  }, [meetingState.error]);

  useEffect(() => {
    return () => {
      leaveMeeting();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (meetingState.joined && meetingState.roomId && meetingState.roomId !== roomId) {
      // Navigating to a different room while joined resets the meeting state first.
      leaveMeeting();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingState.joined, meetingState.roomId, roomId]);

  return (
    <div className="room-page">
      <header className="meeting-header">
        <div className="info">
          <h2>Room: {roomId}</h2>
          <p>Only one speaker at a time. Each turn lasts two minutes with guided prompts.</p>
        </div>
        {meetingState.joined ? (
          <div className="header-actions">
            {currentSpeaker ? (
              <div className="current-speaker">
                <span className="label">Speaking</span>
                <span className="value">{currentSpeaker.name}</span>
              </div>
            ) : (
              <div className="current-speaker waiting">
                <span className="label">Waiting for speaker</span>
              </div>
            )}
            <button type="button" className="ghost" onClick={handleLeave}>
              Leave
            </button>
          </div>
        ) : null}
      </header>

      {meetingState.joined ? (
        <div className="meeting-grid">
          <section className="stage">
            <div className="prompt-card">
              <h3>Current Prompt</h3>
              <p>{activePrompt}</p>
              {isHost ? (
                <button type="button" className="ghost" onClick={advanceTurn}>
                  Next Speaker
                </button>
              ) : null}
            </div>
            <div className="queue-card">
              <h4>Up Next</h4>
              {upcomingSpeakers.length ? (
                <ul>
                  {upcomingSpeakers.map((participant) => (
                    <li key={participant.uid}>{participant.name}</li>
                  ))}
                </ul>
              ) : (
                <p className="empty">No one else in the queue yet.</p>
              )}
            </div>
          </section>

          <section className="participants">
            {participants.length ? (
              participants.map((participant) => (
                <ParticipantTile
                  key={participant.uid}
                  participant={participant}
                  isCurrentSpeaker={participant.uid === meetingState.currentSpeakerUid}
                  countdownSeconds={countdownSeconds}
                  isLocal={participant.uid === localUid}
                />
              ))
            ) : (
              <div className="empty">Waiting for participants to join…</div>
            )}
          </section>
        </div>
      ) : (
        <div className="join-overlay">
          <form className="join-card" onSubmit={handleJoin}>
            <h2>Join Room {roomId}</h2>
            <label>
              Your name
              <input
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="e.g. Jordan"
                required
              />
            </label>
            {localError ? <div className="error">{localError}</div> : null}
            <button type="submit" className="primary" disabled={joining}>
              {joining ? 'Joining…' : 'Join Meeting'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

export default Room;
