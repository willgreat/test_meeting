import { useEffect, useRef } from 'react';

const formatSeconds = (seconds) => {
  const safeSeconds = Math.max(0, seconds ?? 0);
  const minutes = Math.floor(safeSeconds / 60)
    .toString()
    .padStart(2, '0');
  const remainder = (safeSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${remainder}`;
};

const ParticipantTile = ({ participant, isCurrentSpeaker, countdownSeconds, isLocal }) => {
  const containerRef = useRef(null);

  useEffect(() => {
    if (participant.videoTrack && containerRef.current) {
      participant.videoTrack.play(containerRef.current);
      return () => {
        participant.videoTrack.stop();
      };
    }
    return undefined;
  }, [participant.videoTrack]);

  return (
    <div className={`participant ${isCurrentSpeaker ? 'active' : ''}`}>
      <div className="video" ref={containerRef} />
      <div className="meta">
        <div className="name">
          {participant.name}
          {isLocal ? ' (You)' : ''}
        </div>
        {isCurrentSpeaker && countdownSeconds != null ? (
          <div className="countdown">{formatSeconds(countdownSeconds)}</div>
        ) : null}
      </div>
    </div>
  );
};

export default ParticipantTile;
