// Works out the foley.js sounds away from the game, so none of them costs it a
// frame. Sent { rate, todo: [[name, take]...] }; sends each back as it's done.
import { render } from './foley.js';

onmessage = ({ data: { rate, todo } }) => {
    for (const [name, v] of todo) {
        const d = render(name, v, rate).slice();
        postMessage({ name, v, d }, [d.buffer]);
    }
};
