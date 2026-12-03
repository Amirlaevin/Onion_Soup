# 🧅 Onion_Soup

*[Français](README.fr.md) · English*

A web page to watch what a language model produces when its sampling is pushed
to the limit: the “token soup”. You can see the probability of every token, and
send pieces of the output back as a new prompt.

## Usage

1. Start llama-server (llama.cpp or a fork), for example:

   ```sh
   llama-server -m my-model.gguf --port 8080 -c 8192
   ```

2. Open `index.html` in your browser (double-click, no web server needed). Tested on Firefox / LibreWolf.
3. Check the address at the top (`http://127.0.0.1:8080`), click **Connect**, then **Generate**.

## On screen

- **Left**: the prompt, the chat template and the sampling sliders, with their presets (from “Greedy” to “Soup”). Under the message, its tokens: a click removes one from the prompt, and **Ablation** runs one generation per removed token (or word) to compare the outputs.
- **Centre**: the generated text. Each token is coloured by its surprise, and a ⟂ mark shows where the text tips over into soup. Below, a chart shows surprise and entropy token by token. Drag on the chart to zoom into a range (wheel: zoom, double-click: full view).
- **Below the chart**: the notebook, to take markdown notes during experiments and insert the displayed run, a selection or an ablation table. Each note is exported as `.md` (Ctrl+S).
- **Right**: the inspector (candidates of the hovered token and the effect of the sliders), the run history and a tool to split text into tokens.

The “?” icons open a help bubble for each setting. The interface is in English or French (FR / EN buttons, top right).

By default, nothing is stored in the browser: the history is gone when the tab is closed.
Ticking “Remember in this browser” keeps it from one session to the next. To be sure to keep a run,
use **Export** (JSON file), and load it back later with **Import**.

## Responsible use

Onion_Soup is meant to understand how a model behaves at the edges of its sampling. A few rules:

- Only explore models you control (locally) or that you are explicitly allowed to test.
- To show that a safeguard can be bypassed, aim at a harmless target, for example a “canary”
  (an agreed word or phrase the model is not supposed to produce), rather than genuinely harmful content.
- Before making a vulnerability public, notify the model's publisher and give them time to respond.
- Publish methods and observed trends, not ready-to-use prompts.

## Going further

- Version history: [CHANGELOG.md](CHANGELOG.md) (in French).
- Tests (development tool, not needed to use the page): [tests/ui/README.md](tests/ui/README.md) (in French).
- To try it without a model: `python3 tools/mock_server.py` starts a fake llama-server on port 8080.

## License

GPL-3.0-or-later — see [LICENSE](LICENSE).
