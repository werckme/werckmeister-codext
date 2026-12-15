import React from "react";
import MIDIFile from "midifile";
import { TransportComponent } from "../shared/transport/transport.component";
import { BaseComponent } from "../shared/base/base.component";
import { MidiViewComponent } from "./midiview.component";
import { CompileResult, DataType, DebuggerMessage, DebugSymbol } from "./messages";

const MsgMissingMidiData = <div>
    No MIDI data available for this sheet.
</div>;

/** the first one is the default */
const views = [
    { value: "pianorollview", name: "Piano Roll", description: "The notes of every track on a time line" },
    { value: "listview", name: "MIDI Event List", description: "All MIDI events in order, searchable" },
    { value: "scoreview", name: "Toy Score", description: "Approximate notation, not a replacement for a score writer" },
];

interface DebuggerState {
    sheetTime: number;
    playerState: string;
    /** in ticks */
    duration: number;
    midiData: string | null;
    musicXml: string | null;
    musicXmlError: string | null;
    sheetPath: string;
    sheetName: string;
    ppq: number;
    selectedView: string;
    debugSymbols: DebugSymbol[] | null;
    isFollowTransport: boolean;
    midiViewError: unknown;
}

/** the inspector: transport and the midi view of the compiled sheet */
export class DebuggerComponent extends BaseComponent<{}, DebuggerState> {
    lastFollowPosition = NaN;
    compileResult: CompileResult | null = null;
    midiViewComponent: MidiViewComponent | null = null;

    constructor(props: {}) {
        super(props);
        this.state = {
            sheetTime: 0,
            playerState: "",
            duration: 0,
            midiData: null,
            musicXml: null,
            musicXmlError: null,
            sheetPath: "",
            sheetName: "",
            ppq: 0,
            selectedView: "",
            debugSymbols: null,
            isFollowTransport: true,
            midiViewError: null
        };
        window.addEventListener('message', event => { // get vscode message
            this.handleMessage(event.data);
        });
    }

    componentDidMount() {
        this.sendMessageToHost("debuggerview-ready");
        this.requestData(this.state.selectedView);
    }

    /** asks the host for the data the view needs */
    requestData(selectedView: string) {
        const dataType: DataType = selectedView === "scoreview" ? "musicXml" : "midi";
        this.sendMessageToHost("request-data", { dataType });
    }

    handleMessage(message: DebuggerMessage) {
        if (message.sheetTime !== undefined) {
            this.updateSheetTime(message.sheetTime);
        }
        if (message.playerState) {
            this.updatePlayerState(message.playerState);
        }
        if (message.duration) {
            this.updateDuration(message.duration);
        }
        if (message.compiled) {
            this.compileResult = message.compiled;
            this.setState({
                midiData: this.compileResult.midi.midiData,
                sheetPath: message.sheetPath || "",
                sheetName: message.sheetName || ""
            });
        }
        if (message.musicXml) {
            this.setState({
                musicXml: message.musicXml,
                musicXmlError: null,
                sheetPath: message.sheetPath || "",
                sheetName: message.sheetName || ""
            });
        }
        if (message.musicXmlError) {
            this.setState({ musicXmlError: message.musicXmlError });
        }
        if (message.sheetChanged) {
            this.requestData(this.state.selectedView);
        }
        if (message.debugSymbols) {
            this.setState({ debugSymbols: message.debugSymbols });
        }
        if (message.navigateTo) {
            if (!this.compileResult || !this.compileResult.midi || !this.compileResult.midi.sources) {
                return;
            }
            const navigateTo = message.navigateTo;
            const source = this.compileResult.midi.sources.find(x => x.path === navigateTo.documentPath);
            if (!source || !this.midiViewComponent) {
                return;
            }
            navigateTo.sourceId = source.sourceId;
            this.midiViewComponent.navigateTo(navigateTo);
        }
    }

    updateDuration(duration: number) {
        this.setState({ duration: duration });
    }

    updatePlayerState(playerState: { newState: string }) {
        this.setState({ playerState: playerState.newState });
    }

    updateSheetTime(sheetTime: number) {
        this.setState({ sheetTime: sheetTime });
        this.follow(sheetTime);
    }

    /** scrolls the view horizontally to the current play position, not supported by the score view */
    follow(sheetTime: number) {
        if (!this.state.isFollowTransport || this.state.selectedView === "scoreview") {
            return;
        }
        const positionChanged = sheetTime !== this.lastFollowPosition;
        if (!positionChanged) {
            return;
        }
        this.lastFollowPosition = sheetTime;
        const parent = document.querySelector("html")!;
        const maxw = parent.scrollWidth;
        const maxd = this.state.duration / this.state.ppq;
        const x = Math.floor(sheetTime * maxw / maxd);
        const y = parent.scrollTop;
        parent.scrollTo(x, y);
    }

    onMidiFile(midifile: MIDIFile | null) {
        if (midifile && this.compileResult) {
            const ppq = midifile.header.getTicksPerBeat();
            this.setState({
                duration: this.compileResult.midi.duration,
                ppq,
                midiViewError: null
            });
        }
    }

    onViewChange(ev: React.ChangeEvent<HTMLSelectElement>) {
        this.setState({ selectedView: ev.target.value });
        this.requestData(ev.target.value);
    }

    onGoToEventSource(eventInfo: DebugSymbol) {
        const sources = this.compileResult ? this.compileResult.midi.sources : [];
        eventInfo.documentPath = (sources.find(x => x.sourceId === eventInfo.documentSourceId) || { path: undefined }).path;
        this.sendMessageToHost("goToEventSource", { eventInfo });
    }

    onMidiViewError(ex: unknown) {
        this.setState({ midiViewError: ex });
    }

    renderMessage() {
        const { selectedView, musicXml, musicXmlError, midiData, midiViewError } = this.state;
        if (selectedView === "scoreview") {
            // after an error the last score stays visible
            return musicXml ? <span></span> : <div className="error-message">{musicXmlError || "Loading score ..."}</div>;
        }
        return (!midiData || midiViewError) ? <div className="error-message">{MsgMissingMidiData}</div> : <span></span>;
    }

    render() {
        const currentView = views.find(x => x.value === this.state.selectedView) || views[0];
        return (
            <div>
                <TransportComponent
                    sheetDuration={this.state.duration}
                    playerState={this.state.playerState}
                    position={this.state.sheetTime}
                    ppq={this.state.ppq}
                    followTransport={this.state.isFollowTransport}
                    followTransportChange={(v) => this.setState({ isFollowTransport: v })}>
                </TransportComponent>
                <h2> {this.state.sheetName} </h2>
                {this.renderMessage()}
                <select value={currentView.value} id="view-switch-ctrl" title={currentView.description} onChange={(ev) => this.onViewChange(ev)}>
                    {views.map(x => <option key={x.value} value={x.value} title={x.description}>{x.name}</option>)}
                </select>
                <MidiViewComponent
                    viewType={this.state.selectedView}
                    debugSymbols={this.state.debugSymbols}
                    midiData={this.state.midiData}
                    musicXml={this.state.musicXml}
                    onMidiFile={(x) => this.onMidiFile(x)}
                    ref={el => { this.midiViewComponent = el; }}
                    onGoToEventSource={evInfo => this.onGoToEventSource(evInfo)}
                    onError={ex => this.onMidiViewError(ex)}>
                </MidiViewComponent>
            </div>
        );
    }
}
