import { Navigate, Route, Routes } from 'react-router-dom';
import Home from './routes/Home';
import Room from './routes/Room';
import { MeetingProvider } from './context/MeetingContext';

function App() {
  return (
    <MeetingProvider>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/room/:roomId" element={<Room />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </MeetingProvider>
  );
}

export default App;
