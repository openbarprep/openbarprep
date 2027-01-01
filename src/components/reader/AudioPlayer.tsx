/**
 * The section read aloud, under the heading it belongs to.
 *
 * The browser's own player and nothing else: no custom transport, no client
 * JavaScript, no third-party embed. A reader who wants the audio gets the
 * controls their own browser gives them, which are the ones they already know
 * how to use and the ones their screen reader already speaks.
 *
 * `preload="none"` because most readers will not press play: the file is not
 * fetched until it is asked for, so a section with a recording costs a reader
 * who reads it nothing.
 */

export function AudioPlayer({ src }: { src: string }) {
  return (
    <div className="secaudio">
      <p className="label secaudio-lab">Listen</p>
      <audio className="secaudio-player" controls preload="none" src={src}>
        <a href={src}>Download the recording</a>
      </audio>
    </div>
  );
}
