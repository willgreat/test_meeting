import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import '../styles/home.css';

const generateRoomId = () => Math.random().toString(36).substring(2, 8);

const Home = () => {
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState(() => sessionStorage.getItem('displayName') || '');
  const [roomCode, setRoomCode] = useState('');
  const placeholderRoom = useMemo(generateRoomId, []);

  const handleCreateRoom = () => {
    const roomId = generateRoomId();
    navigate(`/room/${roomId}`);
  };

  const handleJoin = (event) => {
    event.preventDefault();
    if (!displayName.trim() || !roomCode.trim()) {
      return;
    }
    sessionStorage.setItem('displayName', displayName.trim());
    navigate(`/room/${roomCode.trim()}`);
  };

  return (
    <main className="home">
      <section className="card">
        <h1>Agora Turn-Taking Meeting</h1>
        <p className="subtitle">
          Drop into a meeting by sharing a link like <code>/room/{placeholderRoom}</code>.
          Up to 17 participants can collaborate with guided prompts and automatic turn-taking.
        </p>

        <div className="actions">
          <button type="button" className="primary" onClick={handleCreateRoom}>
            Create New Room
          </button>
        </div>

        <form className="join-form" onSubmit={handleJoin}>
          <label>
            Your name
            <input
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="e.g. Alex"
              required
            />
          </label>
          <label>
            Room code
            <input
              value={roomCode}
              onChange={(event) => setRoomCode(event.target.value)}
              placeholder="e.g. team-sync"
              required
            />
          </label>
          <button type="submit" className="secondary">
            Join Room
          </button>
        </form>
      </section>
    </main>
  );
};

export default Home;
