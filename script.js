// Copy code functionality with fallback for HTTP sites
function copyCode(button) {
    const codeBlock = button.parentElement;
    const code = codeBlock.querySelector('code');
    const text = code.textContent;
    const originalText = button.textContent;
    
    function showSuccess() {
        button.textContent = 'Copied!';
        button.style.backgroundColor = 'rgba(34, 197, 94, 0.2)';
        
        setTimeout(() => {
            button.textContent = originalText;
            button.style.backgroundColor = 'rgba(255, 255, 255, 0.1)';
        }, 2000);
    }
    
    function showError() {
        button.textContent = 'Failed';
        setTimeout(() => {
            button.textContent = originalText;
        }, 2000);
    }
    
    // Try modern clipboard API first (requires HTTPS)
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(showSuccess).catch(() => {
            // Fallback to older method
            copyTextFallback(text) ? showSuccess() : showError();
        });
    } else {
        // Use fallback method directly
        copyTextFallback(text) ? showSuccess() : showError();
    }
}

// Fallback copy method for HTTP sites
function copyTextFallback(text) {
    try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        textarea.style.top = '-9999px';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        const successful = document.execCommand('copy');
        document.body.removeChild(textarea);
        return successful;
    } catch (err) {
        console.error('Fallback copy failed: ', err);
        return false;
    }
}

// Smooth scrolling for anchor links
document.querySelectorAll('a[href^="#"]').forEach(anchor => {
    anchor.addEventListener('click', function (e) {
        e.preventDefault();
        const target = document.querySelector(this.getAttribute('href'));
        if (target) {
            const elementPosition = target.getBoundingClientRect().top;
            const offsetPosition = elementPosition + window.pageYOffset - 24;

            window.scrollTo({
                top: offsetPosition,
                behavior: 'smooth'
            });
        }
    });
});

// ---------------------------------------------------------------------------
// Animated terminal story: two agents coordinating on one board.
// Commands are typed out char-by-char; responses appear after a beat.
// Uses the real output captured from the cainban CLI. Loops forever.
// ---------------------------------------------------------------------------
(() => {
    const term = document.getElementById('terminal');
    if (!term) return;

    // One source of truth for the whole scene.
    // type: 'note' = dim narration, 'cmd' = typed command, 'out' = response.
    const script = [
        { type: 'note', text: '# two agents share one board — watch them stay in sync' },
        { type: 'cmd', agent: 'a', text: 'cainban add "Refactor auth module" --priority high' },
        { type: 'out', text: "Created task #1 [high] in board 'cainban-demo': Refactor auth module" },
        { type: 'cmd', agent: 'b', text: 'cainban add "Write integration tests" --priority high' },
        { type: 'out', text: "Created task #3 [high] in board 'cainban-demo': Write integration tests" },
        { type: 'note', text: '# each agent claims its own task — at the same time' },
        { type: 'cmd', agent: 'a', text: 'cainban move 1 doing' },
        { type: 'out', text: 'Moved task #1 "Refactor auth module" to doing' },
        { type: 'cmd', agent: 'b', text: 'cainban move 3 doing', comment: '# same board, no clash' },
        { type: 'out', text: 'Moved task #3 "Write integration tests" to doing' },
        { type: 'note', text: '# agent-b notices a dependency and records it' },
        { type: 'cmd', agent: 'b', text: 'cainban link 3 1 depends_on' },
        { type: 'out', text: 'Linked task 3 depends_on task 1' },
        { type: 'note', text: '# the board reflects both agents, consistently' },
        { type: 'cmd', agent: 'a', text: 'cainban list' },
        { type: 'out', text: 'DOING:\n  #3 [high] Write integration tests\nDONE:\n  #1 [high] Refactor auth module' },
    ];

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function agentTag(a) {
        return `<span class="agent agent-${a}">agent-${a}</span> `;
    }

    // Render the entire scene instantly (reduced-motion / fallback).
    function renderStatic() {
        term.innerHTML = script.map((step) => {
            if (step.type === 'note') {
                return `<div class="terminal-line comment">${esc(step.text)}</div>`;
            }
            if (step.type === 'cmd') {
                const c = step.comment ? `   <span class="comment">${esc(step.comment)}</span>` : '';
                return `<div class="terminal-line">${agentTag(step.agent)}<span class="prompt">$</span> ${esc(step.text)}${c}</div>`;
            }
            return `<div class="terminal-line output">${esc(step.text)}</div>`;
        }).join('') + '<div class="terminal-line"><span class="prompt cursor">&nbsp;</span></div>';
    }

    function addLine(html, cls) {
        const el = document.createElement('div');
        el.className = 'terminal-line' + (cls ? ' ' + cls : '');
        el.innerHTML = html;
        term.appendChild(el);
        term.scrollTop = term.scrollHeight;
        return el;
    }

    async function typeInto(el, prefix, text, comment) {
        for (let i = 1; i <= text.length; i++) {
            el.innerHTML = prefix + esc(text.slice(0, i)) + '<span class="caret"></span>';
            term.scrollTop = term.scrollHeight;
            await sleep(18 + Math.random() * 40);
        }
        const c = comment ? `   <span class="comment">${esc(comment)}</span>` : '';
        el.innerHTML = prefix + esc(text) + c;
    }

    async function playOnce() {
        term.innerHTML = '';
        for (const step of script) {
            if (step.type === 'note') {
                addLine(esc(step.text), 'comment');
                await sleep(650);
            } else if (step.type === 'cmd') {
                const prefix = agentTag(step.agent) + '<span class="prompt">$</span> ';
                const el = addLine(prefix + '<span class="caret"></span>');
                await sleep(260);
                await typeInto(el, prefix, step.text, step.comment);
                await sleep(260);
            } else {
                await sleep(220);
                addLine(esc(step.text), 'output');
                await sleep(520);
            }
        }
        // resting cursor
        addLine('<span class="prompt cursor">&nbsp;</span>');
    }

    async function loop() {
        // eslint-disable-next-line no-constant-condition
        while (true) {
            await playOnce();
            await sleep(3800);
        }
    }

    // Start once the terminal scrolls into view; render static if reduced motion.
    if (prefersReduced) {
        renderStatic();
        return;
    }

    let started = false;
    const io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (entry.isIntersecting && !started) {
                started = true;
                io.disconnect();
                loop();
            }
        });
    }, { threshold: 0.35 });
    io.observe(term);
})();

// ---------------------------------------------------------------------------
// Animated TUI story: the real `cainban tui` board, driven by scripted keys.
// Layout + status bar mirror the actual Bubble Tea TUI. Loops forever.
// ---------------------------------------------------------------------------
(() => {
    const stage = document.getElementById('tui-board');
    if (!stage) return;

    // Real tasks captured from a cainban board, by column.
    // prio dots: low ●, med ●●, high ●●●, crit 🔥 (mirrors the TUI).
    const initial = {
        todo:  [{ t: 'Add rate limiting', p: 'med' }, { t: 'Update API docs', p: 'low' }],
        doing: [{ t: 'Refactor auth module', p: 'high' }, { t: 'Write integration tests', p: 'high' }],
        done:  [{ t: 'Fix flaky CI run', p: 'crit' }],
    };

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const cols = ['todo', 'doing', 'done'];
    const titles = { todo: '📝 Todo', doing: '🔄 Doing', done: '✅ Done' };

    function dots(p) {
        if (p === 'crit') return '<span class="tui-dots dot-crit">🔥</span>';
        if (p === 'high') return '<span class="tui-dots dot-high">●●●</span>';
        if (p === 'med') return '<span class="tui-dots dot-med">●●</span>';
        return '<span class="tui-dots dot-low">●</span>';
    }

    // state: deep copy of initial, plus cursor (column index + row index)
    let board, cur;

    function render(status, movingKey) {
        const columnsHtml = cols.map((c, ci) => {
            const cards = board[c].map((card, ri) => {
                const sel = ci === cur.col && ri === cur.row ? ' selected' : '';
                const mv = movingKey === c + ':' + card.t ? ' moving' : '';
                const arrow = sel ? '> ' : '  ';
                return `<div class="tui-card${sel}${mv}">${arrow}${dots(card.p)} ${card.t}</div>`;
            }).join('');
            return `<div class="tui-col">
                <div class="tui-col-title">${titles[c]} (${board[c].length})</div>
                ${cards}
            </div>`;
        }).join('');
        stage.innerHTML = `
            <div class="tui-title">Cainban - tui-demo</div>
            <div class="tui-columns">${columnsHtml}</div>
            <div class="tui-status">${status || 'h/l: columns • j/k: navigate • PgUp/PgDn: scroll • enter: move • q: quit'}</div>`;
    }

    function reset() {
        board = JSON.parse(JSON.stringify(initial));
        cur = { col: 0, row: 0 };
    }

    function clampRow() {
        const len = board[cols[cur.col]].length;
        if (cur.row > len - 1) cur.row = Math.max(0, len - 1);
    }

    // scripted keystrokes: [key label shown in status, action]
    async function playOnce() {
        reset();
        render();
        await sleep(1200);

        const press = async (label, fn, pause = 900) => {
            render('<b>' + label + '</b> pressed');
            fn();
            clampRow();
            await sleep(120);
            render('<b>' + label + '</b> pressed');
            await sleep(pause);
        };

        // Move selection down in Todo
        await press('j', () => { cur.row = Math.min(cur.row + 1, board.todo.length - 1); });
        // Back up to the top task
        await press('k', () => { cur.row = Math.max(cur.row - 1, 0); });
        // enter: move "Add rate limiting" todo -> doing
        {
            render('<b>enter</b> pressed');
            const moved = board.todo.splice(cur.row, 1)[0];
            board.doing.push(moved);
            render('moved <b>' + moved.t + '</b> → doing', 'doing:' + moved.t);
            await sleep(1300);
            cur = { col: 0, row: 0 };
            render();
            await sleep(900);
        }
        // l: jump to Doing column
        await press('l', () => { cur.col = 1; cur.row = 0; });
        // j: down to the task we just moved / second item
        await press('j', () => { cur.row = Math.min(cur.row + 1, board.doing.length - 1); });
        // enter: move it doing -> done
        {
            render('<b>enter</b> pressed');
            const moved = board.doing.splice(cur.row, 1)[0];
            board.done.push(moved);
            render('moved <b>' + moved.t + '</b> → done', 'done:' + moved.t);
            await sleep(1300);
            cur = { col: 1, row: 0 };
            render();
            await sleep(1100);
        }
    }

    async function loop() {
        while (true) {          // eslint-disable-line no-constant-condition
            await playOnce();
            await sleep(2600);
        }
    }

    if (prefersReduced) {
        reset();
        render();
        return;
    }

    let started = false;
    const io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (entry.isIntersecting && !started) {
                started = true;
                io.disconnect();
                loop();
            }
        });
    }, { threshold: 0.3 });
    io.observe(stage);
})();

// Feature cards hover effect enhancement
document.querySelectorAll('.feature').forEach(feature => {
    feature.addEventListener('mouseenter', () => {
        feature.style.transform = 'translateY(-8px) scale(1.02)';
    });
    
    feature.addEventListener('mouseleave', () => {
        feature.style.transform = 'translateY(0) scale(1)';
    });
});

// Intersection Observer for animations
const observerOptions = {
    threshold: 0.1,
    rootMargin: '0px 0px -50px 0px'
};

const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
        if (entry.isIntersecting) {
            entry.target.classList.add('animate-in');
        }
    });
}, observerOptions);

// Observe all sections for animations
document.querySelectorAll('.features, .install, .cta').forEach(section => {
    observer.observe(section);
});

// Add CSS for animations
const style = document.createElement('style');
style.textContent = `
    .features, .install, .cta {
        opacity: 0;
        transform: translateY(30px);
        transition: opacity 0.6s ease, transform 0.6s ease;
    }
    
    .animate-in {
        opacity: 1 !important;
        transform: translateY(0) !important;
    }
    
    @media (prefers-reduced-motion: reduce) {
        .features, .install, .cta {
            opacity: 1;
            transform: none;
            transition: none;
        }
    }
`;
document.head.appendChild(style);