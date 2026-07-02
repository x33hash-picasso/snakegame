/**
 * NEON SNAKE - SYNTHWAVE ARCADE GAME ENGINE
 * Core Javascript Logic, Canvas Rendering, and Web Audio SFX Engine.
 */

// Grid Constants
const GRID_CELLS = 30; // 30x30 grid
let CANVAS_SIZE = 600;
let CELL_SIZE = CANVAS_SIZE / GRID_CELLS;

// Canvas setup
const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

// Game State Variables
let snake = [];
let direction = 'RIGHT';
let nextDirection = 'RIGHT';
let gameInterval = null;
let gameMode = 'classic'; // classic, portal, obstacles
let baseTickSpeed = 80;    // Tick speed in ms
let currentTickSpeed = 80;
let obstacles = [];
let score = 0;
let highScore = 0;
let multiplier = 1.0;
let applesEaten = 0;
let startTime = 0;
let elapsedTime = 0;
let isPaused = false;
let isPlaying = false;
let screenShakeActive = false;

// Item States
let food = { x: 0, y: 0, type: 'apple' }; // type: apple, star, shield, boost
let spawnTimer = null;

// Power-up durations & States
let activeShield = false;
let activeBoost = false;
let activeSlow = false; // Bullet time from gold star
let invulnerabilityFrames = 0; // Flashing state when shield is consumed

let boostTimer = 0;
let slowTimer = 0;

// Particle Engine
let particles = [];

// Audio Context (Web Audio API)
let audioCtx = null;
let masterVolumeNode = null;

// Default Leaderboard
let leaderboard = [
    { name: 'ZEE', score: 500 },
    { name: 'NEO', score: 400 },
    { name: 'TRN', score: 300 },
    { name: 'CYB', score: 200 },
    { name: 'ARC', score: 100 }
];

// Initialize Audio Context on click
function initAudio() {
    if (audioCtx) return;
    try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AudioContextClass();
        masterVolumeNode = audioCtx.createGain();
        masterVolumeNode.gain.setValueAtTime(parseFloat(document.getElementById('volume-slider').value), audioCtx.currentTime);
        masterVolumeNode.connect(audioCtx.destination);
    } catch (e) {
        console.error('Web Audio API not supported in this browser', e);
    }
}

// Update Master Volume
document.getElementById('volume-slider').addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    if (masterVolumeNode && audioCtx) {
        masterVolumeNode.gain.setValueAtTime(val, audioCtx.currentTime);
    }
});

// Synthesize retro sounds using oscillators
function playSynthSound(freqs, durations, type = 'sine', slide = false) {
    if (!audioCtx) return;
    
    // Resume context if suspended (browser autoplays policies)
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
    
    const now = audioCtx.currentTime;
    let timeOffset = 0;
    
    freqs.forEach((freq, index) => {
        const osc = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();
        
        osc.type = type;
        osc.connect(gainNode);
        gainNode.connect(masterVolumeNode);
        
        const dur = durations[index] || 0.1;
        const start = now + timeOffset;
        
        if (slide && index > 0) {
            osc.frequency.setValueAtTime(freqs[index - 1], start);
            osc.frequency.exponentialRampToValueAtTime(freq, start + dur);
        } else {
            osc.frequency.setValueAtTime(freq, start);
        }
        
        gainNode.gain.setValueAtTime(0.15, start);
        gainNode.gain.exponentialRampToValueAtTime(0.001, start + dur - 0.01);
        
        osc.start(start);
        osc.stop(start + dur);
        
        timeOffset += dur * 0.8; // overlap sounds slightly for speed/flow
    });
}

// Custom Synth SFX Library
const sfx = {
    turn: () => playSynthSound([600, 800], [0.03, 0.03], 'triangle'),
    eatApple: () => playSynthSound([300, 600, 900], [0.08, 0.08, 0.15], 'sine', true),
    eatStar: () => playSynthSound([440, 554, 659, 880], [0.07, 0.07, 0.07, 0.2], 'triangle'),
    eatShield: () => playSynthSound([200, 400, 800], [0.1, 0.1, 0.25], 'sawtooth'),
    eatBoost: () => playSynthSound([150, 300, 600, 1200], [0.06, 0.06, 0.06, 0.18], 'sawtooth', true),
    shieldPop: () => playSynthSound([800, 400, 200], [0.15, 0.15, 0.3], 'triangle', true),
    powerdown: () => playSynthSound([600, 400, 200], [0.1, 0.1, 0.2], 'sine'),
    start: () => playSynthSound([261.63, 329.63, 392.00, 523.25], [0.12, 0.12, 0.12, 0.3], 'sine'),
    crash: () => {
        if (!audioCtx) return;
        // Exploding noise synthesis
        const bufferSize = audioCtx.sampleRate * 0.4;
        const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = Math.random() * 2 - 1;
        }
        
        const noiseNode = audioCtx.createBufferSource();
        noiseNode.buffer = buffer;
        
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(800, audioCtx.currentTime);
        filter.frequency.exponentialRampToValueAtTime(50, audioCtx.currentTime + 0.35);
        
        const gainNode = audioCtx.createGain();
        gainNode.gain.setValueAtTime(0.3, audioCtx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.4);
        
        noiseNode.connect(filter);
        filter.connect(gainNode);
        gainNode.connect(masterVolumeNode);
        
        noiseNode.start();
        
        // Followed by dramatic sub synth plunge
        setTimeout(() => {
            playSynthSound([150, 40], [0.1, 0.5], 'sawtooth', true);
        }, 50);
    }
};

// Particle Class for visual impacts
class Particle {
    constructor(x, y, color) {
        this.x = x;
        this.y = y;
        this.vx = (Math.random() - 0.5) * 8;
        this.vy = (Math.random() - 0.5) * 8;
        this.size = Math.random() * 4 + 2;
        this.color = color;
        this.alpha = 1;
        this.decay = Math.random() * 0.04 + 0.02;
    }
    
    update() {
        this.x += this.vx;
        this.y += this.vy;
        this.alpha -= this.decay;
    }
    
    draw() {
        ctx.save();
        ctx.globalAlpha = this.alpha;
        ctx.shadowColor = this.color;
        ctx.shadowBlur = 10;
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

function spawnParticles(gridX, gridY, color, count = 12) {
    const px = gridX * CELL_SIZE + CELL_SIZE / 2;
    const py = gridY * CELL_SIZE + CELL_SIZE / 2;
    for (let i = 0; i < count; i++) {
        particles.push(new Particle(px, py, color));
    }
}

// Trigger screen shake visual effect
function triggerScreenShake() {
    const enableShake = document.getElementById('shake-toggle').checked;
    if (!enableShake) return;
    
    const board = document.querySelector('.canvas-container');
    board.classList.add('shake');
    setTimeout(() => {
        board.classList.remove('shake');
    }, 300);
}

// Load Leaderboard
function loadLeaderboard() {
    const saved = localStorage.getItem('neon_snake_leaderboard');
    if (saved) {
        leaderboard = JSON.parse(saved);
    }
    updateLeaderboardUI();
}

// Save Leaderboard
function saveLeaderboard() {
    localStorage.setItem('neon_snake_leaderboard', JSON.stringify(leaderboard));
    updateLeaderboardUI();
}

function updateLeaderboardUI() {
    const list = document.getElementById('leaderboard-list');
    list.innerHTML = '';
    // Sort descending
    leaderboard.sort((a, b) => b.score - a.score);
    leaderboard.slice(0, 5).forEach((entry) => {
        const li = document.createElement('li');
        li.innerHTML = `
            <span class="rank-name">${entry.name.toUpperCase()}</span>
            <span class="rank-score">${String(entry.score).padStart(4, '0')}</span>
        `;
        list.appendChild(li);
    });
}

// Menu Navigation & Settings Handlers
const menuOverlay = document.getElementById('menu-overlay');
const pauseOverlay = document.getElementById('pause-overlay');
const gameoverOverlay = document.getElementById('gameover-overlay');
const startBtn = document.getElementById('start-btn');
const resumeBtn = document.getElementById('resume-btn');
const restartBtn = document.getElementById('restart-btn');
const mainMenuBtn = document.getElementById('main-menu-btn');
const playerForm = document.getElementById('new-high-score-form');
const submitScoreBtn = document.getElementById('submit-score-btn');

// Mode Switch
document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        gameMode = btn.dataset.mode;
        initAudio();
        sfx.turn();
    });
});

// Difficulty Speed Switch
document.querySelectorAll('.diff-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        baseTickSpeed = parseInt(btn.dataset.speed);
        currentTickSpeed = baseTickSpeed;
        initAudio();
        sfx.turn();
    });
});

startBtn.addEventListener('click', startGame);
resumeBtn.addEventListener('click', togglePause);
restartBtn.addEventListener('click', startGame);
mainMenuBtn.addEventListener('click', showMainMenu);

// Keyboard Listeners
window.addEventListener('keydown', handleKeyInput);

function handleKeyInput(e) {
    if (!isPlaying) return;
    
    let key = e.key.toUpperCase();
    
    // Prevent default scrolling behavior for gameplay keys
    if (['ARROWUP', 'ARROWDOWN', 'ARROWLEFT', 'ARROWRIGHT', ' ', 'SPACEBAR', 'W', 'A', 'S', 'D'].includes(key)) {
        e.preventDefault();
    }
    
    // Pause trigger
    if (e.key === ' ' || e.key === 'Spacebar') {
        togglePause();
        return;
    }
    
    if (isPaused) return;

    if ((key === 'ARROWUP' || key === 'W') && direction !== 'DOWN') {
        nextDirection = 'UP';
        sfx.turn();
    } else if ((key === 'ARROWDOWN' || key === 'S') && direction !== 'UP') {
        nextDirection = 'DOWN';
        sfx.turn();
    } else if ((key === 'ARROWLEFT' || key === 'A') && direction !== 'RIGHT') {
        nextDirection = 'LEFT';
        sfx.turn();
    } else if ((key === 'ARROWRIGHT' || key === 'D') && direction !== 'LEFT') {
        nextDirection = 'RIGHT';
        sfx.turn();
    }
}

// Mobile Virtual D-Pad Touch Listeners
document.getElementById('ctrl-up').addEventListener('click', () => {
    if (isPlaying && !isPaused && direction !== 'DOWN') { nextDirection = 'UP'; sfx.turn(); }
});
document.getElementById('ctrl-down').addEventListener('click', () => {
    if (isPlaying && !isPaused && direction !== 'UP') { nextDirection = 'DOWN'; sfx.turn(); }
});
document.getElementById('ctrl-left').addEventListener('click', () => {
    if (isPlaying && !isPaused && direction !== 'RIGHT') { nextDirection = 'LEFT'; sfx.turn(); }
});
document.getElementById('ctrl-right').addEventListener('click', () => {
    if (isPlaying && !isPaused && direction !== 'LEFT') { nextDirection = 'RIGHT'; sfx.turn(); }
});
document.getElementById('ctrl-pause').addEventListener('click', togglePause);

// Start game routine
function startGame() {
    initAudio();
    sfx.start();
    
    // Clear state
    score = 0;
    multiplier = 1.0;
    applesEaten = 0;
    activeShield = false;
    activeBoost = false;
    activeSlow = false;
    invulnerabilityFrames = 0;
    
    document.getElementById('shield-indicator').classList.add('hidden');
    document.getElementById('boost-indicator').classList.add('hidden');
    
    updateHUD();
    
    // Re-initialize snake position in the middle, heading right
    snake = [
        { x: 10, y: 15 },
        { x: 9, y: 15 },
        { x: 8, y: 15 }
    ];
    direction = 'RIGHT';
    nextDirection = 'RIGHT';
    
    // Clear and build obstacles if needed
    obstacles = [];
    if (gameMode === 'obstacles') {
        generateObstacles();
    }
    
    // Spawn initial food
    spawnFood();
    
    // Timers
    startTime = Date.now();
    elapsedTime = 0;
    
    // Reset overlay menus
    menuOverlay.classList.add('hidden');
    pauseOverlay.classList.add('hidden');
    gameoverOverlay.classList.add('hidden');
    
    isPaused = false;
    isPlaying = true;
    
    // Start Loop
    if (gameInterval) clearInterval(gameInterval);
    currentTickSpeed = baseTickSpeed;
    gameInterval = setInterval(gameStep, currentTickSpeed);
    
    // Animation loop (handles particles & smooth renders separate from grid speeds)
    requestAnimationFrame(renderLoop);
}

// Primary game mechanics logic tick
function gameStep() {
    if (isPaused || !isPlaying) return;
    
    direction = nextDirection;
    
    // Handle invulnerability flashing countdown
    if (invulnerabilityFrames > 0) {
        invulnerabilityFrames--;
    }
    
    // Head coordinate movement
    const head = { ...snake[0] };
    
    switch (direction) {
        case 'UP': head.y--; break;
        case 'DOWN': head.y++; break;
        case 'LEFT': head.x--; break;
        case 'RIGHT': head.x++; break;
    }
    
    // Collisions check
    let collisionOccurred = false;
    
    // 1. Boundary crash checks
    if (head.x < 0 || head.y < 0 || head.x >= GRID_CELLS || head.y >= GRID_CELLS) {
        if (gameMode === 'portal') {
            // Portal wrapping mode
            if (head.x < 0) head.x = GRID_CELLS - 1;
            if (head.y < 0) head.y = GRID_CELLS - 1;
            if (head.x >= GRID_CELLS) head.x = 0;
            if (head.y >= GRID_CELLS) head.y = 0;
        } else {
            collisionOccurred = true;
        }
    }
    
    // 2. Obstacle crashes
    if (!collisionOccurred && gameMode === 'obstacles') {
        if (obstacles.some(ob => ob.x === head.x && ob.y === head.y)) {
            collisionOccurred = true;
        }
    }
    
    // 3. Body self crashes (skip during initial invulnerability)
    if (!collisionOccurred && invulnerabilityFrames === 0) {
        if (snake.some(segment => segment.x === head.x && segment.y === head.y)) {
            collisionOccurred = true;
        }
    }
    
    // Resolve collision or shield triggers
    if (collisionOccurred) {
        if (activeShield) {
            // Shield breaks, saving player
            activeShield = false;
            invulnerabilityFrames = 15; // flashes for 15 game ticks
            document.getElementById('shield-indicator').classList.add('hidden');
            sfx.shieldPop();
            triggerScreenShake();
            spawnParticles(head.x, head.y, '#00f0ff', 25);
            // Bounce or let them pass safely through
        } else {
            gameOver();
            return;
        }
    }
    
    // Add new head to snake
    snake.unshift(head);
    
    // Check if snake head sits on food
    if (head.x === food.x && head.y === food.y) {
        eatFood();
    } else {
        // Normal move - pop tail
        snake.pop();
    }
    
    // Calculate elapsed time
    elapsedTime = Math.floor((Date.now() - startTime) / 1000);
}

// Eat Food mechanics
function eatFood() {
    applesEaten++;
    
    // Visual indicators & points calculation
    let basePoints = 10;
    let particleColor = '#39ff14'; // default neon green
    
    switch (food.type) {
        case 'apple':
            sfx.eatApple();
            particleColor = '#ff3333';
            multiplier += 0.1;
            break;
            
        case 'star':
            sfx.eatStar();
            particleColor = '#ffea00';
            basePoints = 50;
            multiplier += 0.5;
            // Activate bullet time (slow motion speed reduction)
            activateSlowTime();
            break;
            
        case 'shield':
            sfx.eatShield();
            particleColor = '#00f0ff';
            activeShield = true;
            document.getElementById('shield-indicator').classList.remove('hidden');
            break;
            
        case 'boost':
            sfx.eatBoost();
            particleColor = '#ff007f';
            basePoints = 25;
            multiplier += 0.3;
            // Activate double speed & points
            activateSpeedBoost();
            break;
    }
    
    // Multiply & Add score
    const pointsGained = Math.round(basePoints * multiplier * (activeBoost ? 2 : 1));
    score += pointsGained;
    
    // High Score tracking
    if (score > highScore) {
        highScore = score;
    }
    
    // Particles emission
    spawnParticles(food.x, food.y, particleColor, 20);
    
    updateHUD();
    spawnFood();
}

// Power up helpers
function activateSpeedBoost() {
    activeBoost = true;
    document.getElementById('boost-indicator').classList.remove('hidden');
    
    if (boostTimer) clearTimeout(boostTimer);
    
    // Speed increases (tick duration decreases)
    adjustEngineTickSpeed(baseTickSpeed * 0.6); 
    
    boostTimer = setTimeout(() => {
        activeBoost = false;
        document.getElementById('boost-indicator').classList.add('hidden');
        if (isPlaying && !activeSlow) {
            adjustEngineTickSpeed(baseTickSpeed);
        }
        sfx.powerdown();
    }, 8000); // 8 seconds of speed boost
}

function activateSlowTime() {
    activeSlow = true;
    if (slowTimer) clearTimeout(slowTimer);
    
    // Speed decreases (tick duration increases)
    adjustEngineTickSpeed(baseTickSpeed * 1.5);
    
    slowTimer = setTimeout(() => {
        activeSlow = false;
        if (isPlaying) {
            adjustEngineTickSpeed(activeBoost ? baseTickSpeed * 0.6 : baseTickSpeed);
        }
        sfx.powerdown();
    }, 5000); // 5 seconds of bullet time
}

function adjustEngineTickSpeed(newSpeed) {
    currentTickSpeed = newSpeed;
    if (gameInterval) {
        clearInterval(gameInterval);
        gameInterval = setInterval(gameStep, currentTickSpeed);
    }
}

// Spawn food items
function spawnFood() {
    let validPosition = false;
    let rx, ry;
    
    while (!validPosition) {
        rx = Math.floor(Math.random() * GRID_CELLS);
        ry = Math.floor(Math.random() * GRID_CELLS);
        
        // 1. Check if overlaps with snake
        const hitSnake = snake.some(segment => segment.x === rx && segment.y === ry);
        
        // 2. Check if overlaps with barriers
        const hitObstacle = obstacles.some(ob => ob.x === rx && ob.y === ry);
        
        if (!hitSnake && !hitObstacle) {
            validPosition = true;
        }
    }
    
    // Item Type Chance weights:
    // Standard apple: 70%
    // Boost: 12%
    // Shield: 10%
    // Golden Star: 8%
    const rand = Math.random();
    let type = 'apple';
    
    if (rand > 0.92) {
        type = 'star';
    } else if (rand > 0.82) {
        type = 'shield';
    } else if (rand > 0.70) {
        type = 'boost';
    }
    
    food = { x: rx, y: ry, type: type };
}

// Barrier Generator
function generateObstacles() {
    const numObstacles = 14;
    for (let i = 0; i < numObstacles; i++) {
        let valid = false;
        let ox, oy;
        
        while (!valid) {
            ox = Math.floor(Math.random() * (GRID_CELLS - 4)) + 2; // Keep away from margins slightly
            oy = Math.floor(Math.random() * (GRID_CELLS - 4)) + 2;
            
            // Check if far enough from starting snake (middle rows)
            const tooCloseToCenter = Math.abs(ox - 10) < 5 && Math.abs(oy - 15) < 5;
            
            // Make sure doesn't duplicate positions
            const duplicate = obstacles.some(ob => ob.x === ox && ob.y === oy);
            
            if (!tooCloseToCenter && !duplicate) {
                valid = true;
            }
        }
        
        obstacles.push({ x: ox, y: oy });
    }
}

// HUD visual rendering updater
function updateHUD() {
    document.getElementById('score-val').innerText = String(score).padStart(4, '0');
    document.getElementById('hi-score-val').innerText = String(highScore).padStart(4, '0');
    document.getElementById('multiplier-val').innerText = `x${multiplier.toFixed(1)}`;
}

// Pause mechanism
function togglePause() {
    if (!isPlaying) return;
    isPaused = !isPaused;
    
    if (isPaused) {
        pauseOverlay.classList.remove('hidden');
    } else {
        pauseOverlay.classList.add('hidden');
        initAudio();
    }
    sfx.turn();
}

// Game Over Handler
function gameOver() {
    isPlaying = false;
    clearInterval(gameInterval);
    
    sfx.crash();
    triggerScreenShake();
    
    // Big explosion at head
    spawnParticles(snake[0].x, snake[0].y, '#ff007f', 40);
    
    // Display overlays
    document.getElementById('final-score-val').innerText = score;
    document.getElementById('stat-apples').innerText = applesEaten;
    document.getElementById('stat-time').innerText = `${elapsedTime}s`;
    
    // Check for highscore submission eligibility (Top 5 scores)
    const qualifyingScore = leaderboard.length < 5 || score > leaderboard[leaderboard.length - 1].score;
    
    if (qualifyingScore && score > 0) {
        playerForm.classList.remove('hidden');
        document.getElementById('player-name').focus();
    } else {
        playerForm.classList.add('hidden');
    }
    
    gameoverOverlay.classList.remove('hidden');
}

// Submit score handler
submitScoreBtn.addEventListener('click', () => {
    const input = document.getElementById('player-name');
    const name = input.value.trim().toUpperCase() || 'SNA';
    
    // Insert, Sort, Trim
    leaderboard.push({ name, score });
    leaderboard.sort((a, b) => b.score - a.score);
    leaderboard = leaderboard.slice(0, 5);
    
    saveLeaderboard();
    playerForm.classList.add('hidden');
    input.value = '';
});

// Allow Enter to submit score form
document.getElementById('player-name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        submitScoreBtn.click();
    }
});

function showMainMenu() {
    isPlaying = false;
    clearInterval(gameInterval);
    
    menuOverlay.classList.remove('hidden');
    pauseOverlay.classList.add('hidden');
    gameoverOverlay.classList.add('hidden');
}

// RENDER GRAPHICS LOOP (Handles particles & drawing frames)
function renderLoop() {
    // Canvas dimensions sync
    const container = canvas.parentElement;
    const clientWidth = container.clientWidth || 600;
    const computedSize = Math.max(Math.min(clientWidth, 600), 300);
    
    if (canvas.width !== computedSize) {
        canvas.width = computedSize;
        canvas.height = computedSize;
        CANVAS_SIZE = computedSize;
        CELL_SIZE = CANVAS_SIZE / GRID_CELLS;
    }
    
    // 1. Clear Frame
    ctx.fillStyle = '#060713';
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    
    // 2. Draw retro background grid
    ctx.strokeStyle = '#0e112d';
    ctx.lineWidth = 1;
    for (let i = 0; i <= GRID_CELLS; i++) {
        // Vertical lines
        ctx.beginPath();
        ctx.moveTo(i * CELL_SIZE, 0);
        ctx.lineTo(i * CELL_SIZE, CANVAS_SIZE);
        ctx.stroke();
        // Horizontal lines
        ctx.beginPath();
        ctx.moveTo(0, i * CELL_SIZE);
        ctx.lineTo(CANVAS_SIZE, i * CELL_SIZE);
        ctx.stroke();
    }
    
    // 3. Draw obstacles (if any)
    ctx.save();
    ctx.shadowBlur = 10;
    ctx.shadowColor = '#ff6a00';
    ctx.fillStyle = 'rgba(255, 106, 0, 0.85)';
    ctx.strokeStyle = '#ffae00';
    ctx.lineWidth = 2;
    
    obstacles.forEach(ob => {
        const ox = ob.x * CELL_SIZE;
        const oy = ob.y * CELL_SIZE;
        
        ctx.fillRect(ox + 2, oy + 2, CELL_SIZE - 4, CELL_SIZE - 4);
        ctx.strokeRect(ox + 1, oy + 1, CELL_SIZE - 2, CELL_SIZE - 2);
    });
    ctx.restore();
    
    // 4. Draw Food Item
    if (isPlaying) {
        ctx.save();
        const fx = food.x * CELL_SIZE + CELL_SIZE / 2;
        const fy = food.y * CELL_SIZE + CELL_SIZE / 2;
        const r = CELL_SIZE / 2 - 2;
        
        switch (food.type) {
            case 'apple':
                ctx.shadowColor = varColor('--neon-red');
                ctx.shadowBlur = 15;
                ctx.fillStyle = varColor('--neon-red');
                ctx.beginPath();
                ctx.arc(fx, fy, r, 0, Math.PI * 2);
                ctx.fill();
                break;
                
            case 'star':
                ctx.shadowColor = varColor('--neon-yellow');
                ctx.shadowBlur = 20;
                ctx.fillStyle = varColor('--neon-yellow');
                drawStar(fx, fy, 5, r + 2, r / 2.2);
                break;
                
            case 'shield':
                ctx.shadowColor = varColor('--neon-blue');
                ctx.shadowBlur = 15;
                ctx.fillStyle = varColor('--neon-blue');
                // Draw badge shield
                ctx.beginPath();
                ctx.moveTo(fx - r, fy - r);
                ctx.lineTo(fx + r, fy - r);
                ctx.lineTo(fx + r, fy);
                ctx.quadraticCurveTo(fx, fy + r, fx - r, fy);
                ctx.closePath();
                ctx.fill();
                break;
                
            case 'boost':
                ctx.shadowColor = varColor('--neon-pink');
                ctx.shadowBlur = 15;
                ctx.fillStyle = varColor('--neon-pink');
                // Draw flash lightning bolt
                ctx.beginPath();
                ctx.moveTo(fx + 2, fy - r);
                ctx.lineTo(fx - r + 3, fy + 1);
                ctx.lineTo(fx - 1, fy + 1);
                ctx.lineTo(fx - 3, fy + r);
                ctx.lineTo(fx + r - 3, fy - 1);
                ctx.lineTo(fx + 1, fy - 1);
                ctx.closePath();
                ctx.fill();
                break;
        }
        ctx.restore();
    }
    
    // 5. Draw Particles
    particles.forEach((p, idx) => {
        p.update();
        p.draw();
        if (p.alpha <= 0) {
            particles.splice(idx, 1);
        }
    });
    
    // 6. Draw Snake
    if (isPlaying && snake.length > 0) {
        ctx.save();
        
        // Custom flashing opacity if invulnerable
        if (invulnerabilityFrames > 0 && Math.floor(Date.now() / 60) % 2 === 0) {
            ctx.globalAlpha = 0.3;
        }
        
        // Glow effect
        ctx.shadowBlur = 15;
        ctx.shadowColor = activeBoost ? varColor('--neon-pink') : varColor('--neon-green');
        
        snake.forEach((segment, idx) => {
            const sx = segment.x * CELL_SIZE;
            const sy = segment.y * CELL_SIZE;
            const size = CELL_SIZE - 2;
            
            // Draw head
            if (idx === 0) {
                ctx.fillStyle = '#ffffff'; // bright glowing core for head
                ctx.beginPath();
                ctx.arc(sx + CELL_SIZE / 2, sy + CELL_SIZE / 2, CELL_SIZE / 2 - 1, 0, Math.PI * 2);
                ctx.fill();
                
                // Draw glowing outline
                ctx.lineWidth = 3;
                ctx.strokeStyle = activeBoost ? varColor('--neon-pink') : varColor('--neon-green');
                ctx.stroke();
                
                // Draw eyes looking direction
                ctx.fillStyle = '#000000';
                const eyeRadius = CELL_SIZE / 8;
                let eyeX1, eyeY1, eyeX2, eyeY2;
                
                const eyeOffset = CELL_SIZE / 4;
                if (direction === 'RIGHT') {
                    eyeX1 = sx + CELL_SIZE - eyeOffset; eyeY1 = sy + eyeOffset;
                    eyeX2 = sx + CELL_SIZE - eyeOffset; eyeY2 = sy + CELL_SIZE - eyeOffset;
                } else if (direction === 'LEFT') {
                    eyeX1 = sx + eyeOffset; eyeY1 = sy + eyeOffset;
                    eyeX2 = sx + eyeOffset; eyeY2 = sy + CELL_SIZE - eyeOffset;
                } else if (direction === 'UP') {
                    eyeX1 = sx + eyeOffset; eyeY1 = sy + eyeOffset;
                    eyeX2 = sx + CELL_SIZE - eyeOffset; eyeY2 = sy + eyeOffset;
                } else { // DOWN
                    eyeX1 = sx + eyeOffset; eyeY1 = sy + CELL_SIZE - eyeOffset;
                    eyeX2 = sx + CELL_SIZE - eyeOffset; eyeY2 = sy + CELL_SIZE - eyeOffset;
                }
                
                ctx.beginPath();
                ctx.arc(eyeX1, eyeY1, eyeRadius, 0, Math.PI * 2);
                ctx.arc(eyeX2, eyeY2, eyeRadius, 0, Math.PI * 2);
                ctx.fill();
            } else {
                // Body segments
                // Interpolate colors down the length
                const factor = idx / snake.length;
                ctx.fillStyle = getBodyColor(factor);
                
                // Slightly rounded rectangles
                drawRoundedRect(ctx, sx + 2, sy + 2, size - 2, size - 2, 4);
            }
        });
        
        ctx.restore();
    }
    
    // Loops continuously
    requestAnimationFrame(renderLoop);
}

// Utility to fetch css colors dynamically
function varColor(variableName) {
    return getComputedStyle(document.documentElement).getPropertyValue(variableName).trim();
}

// Draw star shape for gold star items
function drawStar(cx, cy, spikes, outerRadius, innerRadius) {
    let rot = Math.PI / 2 * 3;
    let x = cx;
    let y = cy;
    let step = Math.PI / spikes;

    ctx.beginPath();
    ctx.moveTo(cx, cy - outerRadius);
    for (let i = 0; i < spikes; i++) {
        x = cx + Math.cos(rot) * outerRadius;
        y = cy + Math.sin(rot) * outerRadius;
        ctx.lineTo(x, y);
        rot += step;

        x = cx + Math.cos(rot) * innerRadius;
        y = cy + Math.sin(rot) * innerRadius;
        ctx.lineTo(x, y);
        rot += step;
    }
    ctx.lineTo(cx, cy - outerRadius);
    ctx.closePath();
    ctx.fill();
}

// Render rounded rectangle for segments
function drawRoundedRect(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
    ctx.fill();
}

// Generate gradient of colors along the snake's tail
function getBodyColor(factor) {
    // Normal green -> deep purple/blue gradient
    // Boost pink -> violet gradient
    if (activeBoost) {
        // Pink (#ff007f) -> purple (#9d00ff)
        const r = Math.round(255 - factor * (255 - 157));
        const g = 0;
        const b = Math.round(127 + factor * (255 - 127));
        return `rgb(${r}, ${g}, ${b})`;
    } else {
        // Green (#39ff14) -> Cyan/Blue (#00f0ff)
        const r = Math.round(57 * (1 - factor));
        const g = Math.round(255 - factor * 15);
        const b = Math.round(20 + factor * 235);
        return `rgb(${r}, ${g}, ${b})`;
    }
}

// Run initial loading logic
loadLeaderboard();
showMainMenu();
updateHUD();
