export function BotSphere() {
  return (
    <div className="bot-header__sphere-stack">
      <div className="bot-header__sphere bot-header__sphere--halo">
        <div className="bot-header__sphere-rotate" />
      </div>
      <div className="bot-header__sphere bot-header__sphere--main">
        <div className="bot-header__sphere-rotate" />
        <div className="bot-header__sphere-volume" />
      </div>
    </div>
  );
}