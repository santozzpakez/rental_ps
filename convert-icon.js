const Jimp = require('jimp');
const pngToIco = require('png-to-ico');
const fs = require('fs');

async function convert() {
    console.log('Reading JPG...');
    const image = await Jimp.read('C:\\Users\\Acer Nitro 5\\.gemini\\antigravity-ide\\brain\\ca1e1600-2db7-455a-80a5-ce1822c6f826\\media__1780167679757.jpg');
    console.log('Resizing to 256x256 (standard ICO size)...');
    image.resize(256, 256);
    console.log('Writing temp PNG...');
    await image.writeAsync('temp_icon.png');
    
    console.log('Converting to ICO...');
    const buf = await pngToIco('temp_icon.png');
    fs.writeFileSync('build/icon.ico', buf); // electron-builder standard path
    fs.unlinkSync('temp_icon.png');
    console.log('Done! Icon saved to build/icon.ico');
}

convert().catch(console.error);
