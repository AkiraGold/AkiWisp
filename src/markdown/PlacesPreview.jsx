import { memo, useEffect, useMemo, useRef, useState } from "react";
import FenceFrame from "./FenceFrame";
import { openingStatus } from "./openingHours";
import { placeKey, usePlaceSelection } from "./placeSelection";
import { parsePlacesPayload } from "./placesCards";

function PlaceCard({ place, selected, onSelect }) {
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(place.imageUrl) && !imageFailed;
  const status = useMemo(
    () => openingStatus(place.openingHours),
    [place.openingHours]
  );
  const cardRef = useRef(null);

  useEffect(() => {
    if (!selected || !cardRef.current) return;
    cardRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [selected]);

  return (
    <article
      ref={cardRef}
      className={`place-card${selected ? " place-card--selected" : ""}${
        place.selectionKey ? " place-card--selectable" : ""
      }`}
      data-place-key={place.selectionKey || undefined}
      onClick={() => {
        if (!place.selectionKey) return;
        onSelect?.(place.selectionKey);
      }}
      onKeyDown={(event) => {
        if (!place.selectionKey) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect?.(place.selectionKey);
        }
      }}
      role={place.selectionKey ? "button" : undefined}
      tabIndex={place.selectionKey ? 0 : undefined}
      aria-pressed={place.selectionKey ? selected : undefined}
    >
      {showImage ? (
        <div className="place-card__media">
          <img
            src={place.imageUrl}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
          />
        </div>
      ) : null}
      <div className="place-card__body">
        <div className="place-card__name">{place.name}</div>
        {place.category ? (
          <div className="place-card__meta">{place.category}</div>
        ) : null}
        {place.address ? (
          <div className="place-card__address">{place.address}</div>
        ) : null}
        {status ? (
          <div
            className={`place-card__status place-card__status--${
              status.open ? "open" : "closed"
            }`}
            title="Guess from OpenStreetMap hours — often wrong"
          >
            {status.label}
          </div>
        ) : null}
        {place.openingHours ? (
          <div className="place-card__hours">{place.openingHours}</div>
        ) : null}
        {place.facts?.length ? (
          <dl className="place-card__facts">
            {place.facts.map((fact) => (
              <div key={fact.key} className="place-card__fact">
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        <div className="place-card__actions">
          {place.directionsHref ? (
            <a
              href={place.directionsHref}
              target="_blank"
              rel="noreferrer noopener"
              className="place-card__action"
              onClick={(event) => event.stopPropagation()}
            >
              Directions
            </a>
          ) : null}
          {place.website ? (
            <a
              href={place.website}
              target="_blank"
              rel="noreferrer noopener"
              className="place-card__action"
              onClick={(event) => event.stopPropagation()}
            >
              Website
            </a>
          ) : null}
          {place.phone ? (
            <a
              href={`tel:${place.phone.replace(/\s+/g, "")}`}
              className="place-card__action"
              onClick={(event) => event.stopPropagation()}
            >
              Call
            </a>
          ) : null}
          {place.mobile && place.mobile !== place.phone ? (
            <a
              href={`tel:${place.mobile.replace(/\s+/g, "")}`}
              className="place-card__action"
              onClick={(event) => event.stopPropagation()}
            >
              Mobile
            </a>
          ) : null}
          {place.email ? (
            <a
              href={`mailto:${place.email}`}
              className="place-card__action"
              onClick={(event) => event.stopPropagation()}
            >
              Email
            </a>
          ) : null}
          {place.facebookHref ? (
            <a
              href={place.facebookHref}
              target="_blank"
              rel="noreferrer noopener"
              className="place-card__action"
              onClick={(event) => event.stopPropagation()}
            >
              Facebook
            </a>
          ) : null}
          {place.instagramHref ? (
            <a
              href={place.instagramHref}
              target="_blank"
              rel="noreferrer noopener"
              className="place-card__action"
              onClick={(event) => event.stopPropagation()}
            >
              Instagram
            </a>
          ) : null}
          {place.wikipediaHref ? (
            <a
              href={place.wikipediaHref}
              target="_blank"
              rel="noreferrer noopener"
              className="place-card__action"
              onClick={(event) => event.stopPropagation()}
            >
              Wikipedia
            </a>
          ) : null}
        </div>
        {showImage && place.imageAttribution ? (
          <div className="place-card__attr">{place.imageAttribution}</div>
        ) : null}
      </div>
    </article>
  );
}

function PlacesPreview({ source, language = "places", defer = false }) {
  const { selectedKey, setSelectedKey } = usePlaceSelection();
  const parsed = useMemo(() => {
    try {
      return { ok: true, data: parsePlacesPayload(source) };
    } catch (err) {
      return { ok: false, error: err?.message || "Invalid places payload" };
    }
  }, [source]);

  const places = useMemo(() => {
    if (!parsed.ok) return [];
    return parsed.data.places.map((place) => ({
      ...place,
      selectionKey: placeKey(place.lat, place.lng, place.name),
    }));
  }, [parsed]);

  if (defer) {
    return (
      <div className="code-block rich-fence">
        <div className="code-block__header">
          <span className="code-block__lang">{language}</span>
        </div>
        <div className="rich-fence__preview">
          <div className="rich-fence__loading">Place cards when reply finishes…</div>
        </div>
      </div>
    );
  }

  if (!parsed.ok) {
    return (
      <FenceFrame language={language} source={source} error={parsed.error}>
        <div className="rich-fence__meta">Could not render place cards.</div>
      </FenceFrame>
    );
  }

  const { title } = parsed.data;

  return (
    <FenceFrame language={language} source={source}>
      <div className="places-fence">
        {title ? <div className="places-fence__title">{title}</div> : null}
        <div className="places-fence__list">
          {places.map((place, index) => (
            <PlaceCard
              key={`${index}-${place.name}-${place.address}`}
              place={place}
              selected={
                Boolean(place.selectionKey) && place.selectionKey === selectedKey
              }
              onSelect={setSelectedKey}
            />
          ))}
        </div>
        <p className="places-fence__disclaimer">
          OpenStreetMap data — often missing or outdated. Confirm before you go.
        </p>
      </div>
    </FenceFrame>
  );
}

export default memo(PlacesPreview);
