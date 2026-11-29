mkdir -p public/maps public/sprites tools shared
npm install
node tools/bake-maps.js     # generates public/maps/{meadow,spires,chasm}.png
node server.js              # http://localhost:3000