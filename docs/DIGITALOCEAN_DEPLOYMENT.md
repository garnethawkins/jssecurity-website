# Deployment Guide: DigitalOcean Droplet (Node.js + MySQL)

This guide outlines the steps to deploy the JS Security Website to a DigitalOcean Droplet running Ubuntu. It covers setting up the server, installing MySQL manually, and configuring the Node.js application with a reverse proxy.

## Prerequisites

*   A DigitalOcean account.
*   Access to a terminal (Command Prompt, PowerShell, or Terminal).
*   An SSH Key pair (recommended) or a root password.

## Step 1: Create a Droplet

1.  Log in to DigitalOcean and click **Create** -> **Droplets**.
2.  **Region**: Choose the region closest to your target audience.
3.  **OS**: Choose **Ubuntu** (LTS version, e.g., 22.04 or 24.04).
4.  **Droplet Type**: Basic (Regular SSD is usually sufficient for starting).
5.  **CPU Options**: The $6/mo or $12/mo plan is usually fine for low-traffic Node.js apps.
6.  **Authentication**: Select **SSH Key** (upload your public key) or Password.
7.  **Hostname**: Give it a name (e.g., `jlsecurity-web`).
8.  Click **Create Droplet**.

## Step 2: Initial Server Setup

1.  Copy the IP address of your new Droplet.
2.  SSH into the server:
    ```bash
    ssh root@YOUR_DROPLET_IP
    ```
3.  Update available packages:
    ```bash
    sudo apt update
    sudo apt upgrade -y
    ```

## Step 3: Install and Configure MySQL

Since you requested a non-managed database, we will install MySQL Server directly on the Droplet.

1.  **Install MySQL:**
    ```bash
    sudo apt install mysql-server -y
    ```

2.  **Secure the installation:**
    Run the security script. You will be asked to set a root password and remove insecure defaults.
    ```bash
    sudo mysql_secure_installation
    ```
    *   *Validate Password Plugin*: Optional (Press N if you want simple passwords for dev, Y for strict).
    *   *Remove anonymous users*: Y
    *   *Disallow root login remotely*: Y
    *   *Remove test database*: Y
    *   *Reload privilege tables*: Y

3.  **Create Database and User:**
    Log in to MySQL:
    ```bash
    sudo mysql
    ```

    Run the following SQL commands (replace `your_password` with a strong password):
    ```sql
    -- Create the database
    CREATE DATABASE jlsecurity_db;

    -- Create a dedicated user
    CREATE USER 'jssec_user'@'localhost' IDENTIFIED WITH mysql_native_password BY 'your_strong_password';

    -- Grant privileges
    GRANT ALL PRIVILEGES ON jlsecurity_db.* TO 'jssec_user'@'localhost';

    -- Apply changes
    FLUSH PRIVILEGES;
    EXIT;
    ```

## Step 4: Install Node.js

We will use NodeSource to install a recent version of Node.js (e.g., v18 or v20).

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
```

Verify installation:
```bash
node -v
npm -v
```

## Step 5: Deploy Your Code

You can clone your repository using Git (recommended) or upload files via SCP/SFTP.

1.  **Clone Repository:**
    ```bash
    cd /var/www
    git clone https://github.com/yourusername/your-repo.git jlsecurity
    cd jlsecurity
    ```

2.  **Install Dependencies:**
    ```bash
    npm install --production
    ```

3.  **Configure Environment Variables:**
    Create the `.env` file based on your local setup.
    ```bash
    nano .env
    ```
    Paste your configuration (adjusting for the MySQL credentials created in Step 3):
    ```env
    PORT=3000
    DB_HOST=localhost
    DB_USER=jssec_user
    DB_PASSWORD=your_strong_password
    DB_NAME=jlsecurity_db
    
    # Add other keys required by your app (e.g., Nodemailer SMTP settings, JWT secrets)
    ```
    Press `Ctrl+X`, then `Y`, then `Enter` to save.

## Step 6: Setup Process Manager (PM2)

PM2 keeps your Node.js app running in the background and restarts it if it crashes.

1.  **Install PM2:**
    ```bash
    sudo npm install pm2@latest -g
    ```

2.  **Start the Application:**
    Assuming your entry file is `app.js` or `index.js` (check your package.json):
    ```bash
    pm2 start app.js --name "jlsecurity"
    ```

3.  **Setup Startup Script:**
    This ensures the app starts on server reboot.
    ```bash
    pm2 startup
    ```
    (Run the command output by the previous step).
    ```bash
    pm2 save
    ```

## Step 7: Configure Nginx (Reverse Proxy)

Nginx will handle incoming HTTP traffic on port 80 and forward it to your Node app on port 3000.

1.  **Install Nginx:**
    ```bash
    sudo apt install nginx -y
    ```

2.  **Configure Site:**
    ```bash
    sudo nano /etc/nginx/sites-available/jlsecurity
    ```
    Paste the following:
    ```nginx
    server {
        listen 80;
        server_name yourdomain.com www.yourdomain.com; # Or your Droplet IP if no domain yet

        location / {
            proxy_pass http://localhost:3000; # Match the PORT in your .env
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection 'upgrade';
            proxy_set_header Host $host;
            proxy_cache_bypass $http_upgrade;
        }
    }
    ```

3.  **Enable Site and Restart Nginx:**
    ```bash
    sudo ln -s /etc/nginx/sites-available/jlsecurity /etc/nginx/sites-enabled/
    sudo rm /etc/nginx/sites-enabled/default
    sudo nginx -t
    sudo systemctl restart nginx
    ```

## Step 8: Firewall and SSL (HTTPS)

1.  **Enable UFW (Firewall):**
    ```bash
    sudo ufw allow OpenSSH
    sudo ufw allow 'Nginx Full'
    sudo ufw enable
    ```

2.  **SSL with Certbot (If you have a domain):**
    ```bash
    sudo apt install certbot python3-certbot-nginx -y
    sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com
    ```

Your application should now be live and secured!