import React from "react";
import Chat from "./Chat";

function App() {
  return (
    <div className="min-h-screen">
      <h1 className="h-14 px-4 flex items-center text-xl font-semibold border-b">
        Groq Chat
      </h1>
      <Chat />
    </div>
  );
}

export default App;
