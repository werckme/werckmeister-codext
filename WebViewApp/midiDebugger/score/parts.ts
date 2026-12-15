/**
 * Removes the parts of hidden tracks from the MusicXML.
 * A part belongs to the midi track with the same name, the second "piano" part to the second "piano" track.
 * Parts without a track are always shown.
 */
export function removeHiddenParts(musicXml: string, trackNames: string[], isTrackVisible: (trackIndex: number) => boolean): string {
    if (trackNames.every((_name, trackIndex) => isTrackVisible(trackIndex))) {
        return musicXml;
    }
    const score = new window.DOMParser().parseFromString(musicXml, "text/xml");
    const usedTracks = new Set<number>();
    for (const scorePart of Array.from(score.querySelectorAll("part-list > score-part"))) {
        const partName = scorePart.querySelector("part-name")?.textContent;
        const trackIndex = trackNames.findIndex((name, idx) => name === partName && !usedTracks.has(idx));
        if (trackIndex < 0) {
            continue;
        }
        usedTracks.add(trackIndex);
        if (isTrackVisible(trackIndex)) {
            continue;
        }
        const id = scorePart.getAttribute("id");
        Array.from(score.querySelectorAll("score-partwise > part"))
            .filter(part => part.getAttribute("id") === id)
            .forEach(part => part.remove());
        scorePart.remove();
    }
    return new window.XMLSerializer().serializeToString(score);
}
